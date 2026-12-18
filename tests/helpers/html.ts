// A small strict HTML reader for the planner-web page tests (T031). Test code only.
// It reads what src/planner-web/SPEC.md § Pages promises: a <!doctype html> document with lower-case tag
// and attribute names and attribute values in double quotes. It also wants an explicit end tag for every
// element that is not void; only an `svg` and the elements inside it may close themselves (T045). Anything
// else throws, so text that breaks out of its place is noticed.

export type HtmlElement = {
  readonly tag: string;
  /** Decoded values; "" for an attribute without a value. */
  readonly attrs: ReadonlyMap<string, string>;
  readonly children: (HtmlElement | string)[];
  readonly parent: HtmlElement | null;
};

const VOID = new Set(["br", "hr", "img", "input", "link", "meta", "col", "wbr"]);
/** Elements that do not break a line of text; text on both sides is read as one line. */
const INLINE = new Set(
  "a abbr b code data em i label mark output q s small span strong sub sup time u var".split(" "),
);

const ENTITIES: Readonly<Record<string, string>> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: "\u00a0",
};

/** Replaces entities with their characters; throws on an `&` that starts no entity. */
export function decode(text: string): string {
  return text.replace(/&(?:#x([0-9a-f]+);|#([0-9]+);|([a-z]+[0-9]*);)?/gi, (...groups) => {
    const [whole, hex, decimal, name] = groups as [string, string?, string?, string?];
    if (hex !== undefined) return String.fromCodePoint(Number.parseInt(hex, 16));
    if (decimal !== undefined) return String.fromCodePoint(Number(decimal));
    if (name !== undefined) return ENTITIES[name] ?? whole;
    throw new Error("html: an & that is not escaped");
  });
}

const TOKEN =
  /<!--[\s\S]*?-->|<\/([a-z][a-z0-9-]*)\s*>|<([a-z][a-z0-9-]*)((?:\s+[a-z][a-z0-9-]*(?:="[^"<>]*")?)*)\s*\/?>|[^<]+|</g;
const DOCTYPE = "<!doctype html>";

/** Whether `element` is an `svg` or inside one; there, `<line ... />` closes itself as in a browser. */
const isInSvg = (element: HtmlElement): boolean =>
  element.tag === "svg" || (element.parent !== null && isInSvg(element.parent));

/** The `html` element of a page; throws when the markup is not well formed. */
export function parsePage(html: string): HtmlElement {
  if (!html.startsWith(DOCTYPE)) throw new Error(`html: the page does not start with ${DOCTYPE}`);
  const root: HtmlElement = { tag: "#root", attrs: new Map(), children: [], parent: null };
  let current = root;
  for (const token of html.slice(DOCTYPE.length).matchAll(TOKEN)) {
    const [whole, endTag, startTag, attributes] = token as unknown as [
      string,
      ...(string | undefined)[],
    ];
    if (whole.startsWith("<!--")) continue;
    if (whole === "<") throw new Error("html: a < that starts no lower-case, double-quoted tag");
    if (endTag !== undefined) {
      if (current.tag !== endTag || current.parent === null)
        throw new Error(`html: </${endTag}> closes <${current.tag}>`);
      current = current.parent;
    } else if (startTag !== undefined) {
      const attrs = new Map<string, string>();
      for (const [, name = "", value = ""] of (attributes ?? "").matchAll(
        /([a-z][a-z0-9-]*)(?:="([^"]*)")?/g,
      )) {
        if (attrs.has(name)) throw new Error(`html: two ${name} attributes on <${startTag}>`);
        attrs.set(name, decode(value));
      }
      const element: HtmlElement = { tag: startTag, attrs, children: [], parent: current };
      current.children.push(element);
      const closed = VOID.has(startTag) || (whole.endsWith("/>") && isInSvg(element));
      if (!closed) current = element;
    } else current.children.push(decode(whole));
  }
  if (current !== root) throw new Error(`html: <${current.tag}> is not closed`);
  const page = elements(root).filter((e) => e.parent === root);
  const [only] = page;
  if (only?.tag !== "html" || page.length !== 1) throw new Error("html: not one html element");
  return only;
}

/** Every element below `root`, in document order; only those called `tag` when given. */
export function elements(root: HtmlElement, tag?: string): HtmlElement[] {
  const found: HtmlElement[] = [];
  const walk = (element: HtmlElement): void => {
    for (const child of element.children)
      if (typeof child !== "string") {
        if (tag === undefined || child.tag === tag) found.push(child);
        walk(child);
      }
  };
  walk(root);
  return found;
}

/** The text of an element exactly as a browser's `textContent` gives it. */
export function textContent(element: HtmlElement): string {
  return element.children.map((c) => (typeof c === "string" ? c : textContent(c))).join("");
}

/** The readable text: a line break around every block element, and nothing from `head` or a `textarea`. */
export function readableText(element: HtmlElement): string {
  return element.children
    .map((c) => {
      if (typeof c === "string") return c;
      if (c.tag === "head" || c.tag === "textarea") return "\n";
      return INLINE.has(c.tag) ? readableText(c) : `\n${readableText(c)}\n`;
    })
    .join("");
}

/** The non-empty lines of `readableText`, without spaces and line breaks at the ends. */
export function textLines(element: HtmlElement): string[] {
  return readableText(element)
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line !== "");
}

/** Lines of `page` that `base` does not have (a line that occurs more often counts for each extra time). */
export function newLines(page: HtmlElement, base: HtmlElement): string[] {
  const left = textLines(base);
  return textLines(page).filter((line) => {
    const at = left.indexOf(line);
    if (at >= 0) left.splice(at, 1);
    return at < 0;
  });
}

// ---- Links and forms ----

export function links(root: HtmlElement): string[] {
  return elements(root, "a").map((a) => a.attrs.get("href") ?? "");
}

/** A named form control. Radio buttons with one name count as one control. */
export type Control = {
  readonly name: string;
  readonly value: string;
  /** The values to choose between, for a select or radio buttons; else null. */
  readonly choices: readonly string[] | null;
};

export type Form = {
  readonly action: string;
  readonly method: string;
  readonly controls: readonly Control[];
  readonly element: HtmlElement;
};

function controlsOf(form: HtmlElement): Control[] {
  const controls: Control[] = [];
  const radios = new Map<string, HtmlElement[]>();
  for (const element of elements(form)) {
    const name = element.attrs.get("name");
    if (name === undefined) continue;
    const value = element.attrs.get("value") ?? "";
    if (element.tag === "select") {
      const options = elements(element, "option");
      const valueOf = (o: HtmlElement): string => o.attrs.get("value") ?? textContent(o).trim();
      const chosen = options.find((o) => o.attrs.has("selected")) ?? options[0];
      const picked = chosen === undefined ? "" : valueOf(chosen);
      controls.push({ name, value: picked, choices: options.map(valueOf) });
    } else if (element.tag === "textarea")
      controls.push({ name, value: textContent(element), choices: null });
    else if (element.tag === "button") controls.push({ name, value, choices: null });
    else if (element.tag === "input" && element.attrs.get("type") === "radio")
      radios.set(name, [...(radios.get(name) ?? []), element]);
    else if (element.tag === "input") controls.push({ name, value, choices: null });
  }
  for (const [name, group] of radios) {
    const valueOf = (e: HtmlElement | undefined): string => e?.attrs.get("value") ?? "";
    const value = valueOf(group.find((e) => e.attrs.has("checked")));
    controls.push({ name, value, choices: group.map(valueOf) });
  }
  return controls;
}

export function forms(root: HtmlElement): Form[] {
  return elements(root, "form").map((element) => ({
    action: element.attrs.get("action") ?? "",
    method: (element.attrs.get("method") ?? "get").toLowerCase(),
    controls: controlsOf(element),
    element,
  }));
}

export function formsTo(root: HtmlElement, action: string): Form[] {
  return forms(root).filter((f) => f.action === action);
}

/** The one form with this action; throws when there is not exactly one. */
export function formTo(root: HtmlElement, action: string): Form {
  const found = formsTo(root, action);
  const [only] = found;
  if (only === undefined || found.length > 1)
    throw new Error(`html: expected one form to ${action}, found ${String(found.length)}`);
  return only;
}

/** The one control with this name; throws when there is not exactly one. */
export function control(form: Form, name: string): Control {
  const found = form.controls.filter((c) => c.name === name);
  const [only] = found;
  if (only === undefined || found.length > 1)
    throw new Error(`html: expected one control ${name}, found ${String(found.length)}`);
  return only;
}

/** The distinct control names of a form, sorted. */
export function controlNames(form: Form): string[] {
  return [...new Set(form.controls.map((c) => c.name))].sort();
}
