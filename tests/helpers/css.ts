// A small strict reader for the app's one stylesheet, and the WCAG contrast ratio (T044). Test code only.
// It reads plain rules, also inside one level of `@media`. Nested rules and other at-rules throw, so that
// no declaration is missed without notice.
import type { HtmlElement } from "./html.js";

export type CssRule = {
  /** The condition of the `@media` around the rule, without spaces; null outside `@media`. */
  readonly media: string | null;
  /** The selectors of the list, with single spaces. */
  readonly selectors: readonly string[];
  /** Property and value, in order, in lower case. */
  readonly declarations: readonly (readonly [property: string, value: string])[];
};

const oneSpace = (text: string): string => text.replace(/\s+/g, " ").trim();

function declarationsOf(body: string): CssRule["declarations"] {
  return body.split(";").flatMap((part) => {
    if (part.trim() === "") return [];
    const colon = part.indexOf(":");
    if (colon < 0) throw new Error(`css: no declaration in "${part.trim()}"`);
    const property = part.slice(0, colon).trim().toLowerCase();
    return [[property, oneSpace(part.slice(colon + 1)).toLowerCase()] as const];
  });
}

/** The index of the `}` that closes the `{` at `open`. */
function closing(css: string, open: number): number {
  let depth = 0;
  for (let i = open; i < css.length; i += 1) {
    if (css[i] === "{") depth += 1;
    if (css[i] === "}") depth -= 1;
    if (depth === 0) return i;
  }
  throw new Error("css: a { that is not closed");
}

/** Every rule of a stylesheet, in order. */
export function parseCss(text: string, media: string | null = null): CssRule[] {
  const css = text.replace(/\/\*[\s\S]*?\*\//g, "");
  const rules: CssRule[] = [];
  let from = 0;
  for (let open = css.indexOf("{"); open >= 0; open = css.indexOf("{", from)) {
    const prelude = oneSpace(css.slice(from, open));
    const end = closing(css, open);
    const body = css.slice(open + 1, end);
    if (prelude.startsWith("@media") && media === null)
      rules.push(...parseCss(body, prelude.slice("@media".length).replace(/\s/g, "")));
    else if (prelude.startsWith("@") || prelude === "" || body.includes("{"))
      throw new Error(`css: cannot read "${prelude}"`);
    else {
      const selectors = prelude.split(",").map((s) => s.trim());
      rules.push({ media, selectors, declarations: declarationsOf(body) });
    }
    from = end + 1;
  }
  if (css.slice(from).trim() !== "") throw new Error("css: text after the last rule");
  return rules;
}

/** The values of `property` in the rules for exactly `selector`, in order; inside `@media` too. */
export const valuesOf = (rules: readonly CssRule[], selector: string, property: string): string[] =>
  rules
    .filter((r) => r.selectors.includes(selector))
    .flatMap((r) => r.declarations.filter(([p]) => p === property).map(([, value]) => value));

// ---- Which declarations apply to an element (T045) ----

/** Whether a selector part without combinators, such as `svg`, `.badge` or `[data-bar]`, fits the element. */
function fitsPart(element: HtmlElement, part: string): boolean {
  const classes = (element.attrs.get("class") ?? "").split(/\s+/);
  const simple =
    part.match(/::?[\w-]+(?:\([^)]*\))?|\[[^\]]*\]|\.[\w-]+|#[\w-]+|^[\w-]+|\*/g) ?? [];
  if (simple.join("") !== part) throw new Error(`css: cannot read the selector part "${part}"`);
  const pseudo = simple.filter((s) => s.startsWith(":"));
  const fits = simple
    .filter((s) => !s.startsWith(":"))
    .every((s) => {
      if (s === "*") return true;
      if (s.startsWith(".")) return classes.includes(s.slice(1));
      if (s.startsWith("#")) return element.attrs.get("id") === s.slice(1);
      if (!s.startsWith("[")) return element.tag === s;
      const [, name = "", value] = /^\[([\w-]+)(?:="?([^"\]]*)"?)?\]$/.exec(s) ?? [];
      if (name === "") throw new Error(`css: cannot read the selector part "${s}"`);
      const has = element.attrs.get(name);
      return has !== undefined && (value === undefined || has === value);
    });
  // A pseudo-element is not the element itself; a pseudo-class is only read when the answer depends on it.
  if (!fits || pseudo.some((s) => s.startsWith("::"))) return false;
  return pseudo.every((s) => {
    if (s === ":root") return element.tag === "html";
    const inner = /^:not\((.*)\)$/.exec(s)?.[1];
    if (inner === undefined) throw new Error(`css: cannot read ${s} for <${element.tag}>`);
    return !fitsPart(element, inner);
  });
}

/** Whether a selector fits the element, with spaces (inside) and `>` (child) between its parts. */
function fitsSelector(element: HtmlElement, selector: string): boolean {
  const parts = selector.replace(/\s*>\s*/g, " > ").split(" ");
  const last = parts.pop() ?? "";
  if (!fitsPart(element, last)) return false;
  if (parts.length === 0) return true;
  const child = parts.at(-1) === ">";
  const rest = (child ? parts.slice(0, -1) : parts).join(" ");
  for (let e = element.parent; e !== null; e = child ? null : e.parent)
    if (fitsSelector(e, rest)) return true;
  return false;
}

/** The specificity of a selector as one number. */
function specificity(selector: string): number {
  const count = (pattern: RegExp): number => selector.match(pattern)?.length ?? 0;
  const tags = count(/(?<![\w.#:[="-])[a-z][\w-]*/g);
  return count(/#[\w-]+/g) * 10_000 + count(/\.[\w-]+|\[|(?<!:):(?!:|not)/g) * 100 + tags;
}

/**
 * The declarations for `element` in the order in which they win, the last one strongest: the rules outside
 * `@media` and those with exactly the condition `media`. Inheritance and `!important` are not read.
 */
export function declarationsFor(
  rules: readonly CssRule[],
  element: HtmlElement,
  media: string | null = null,
): CssRule["declarations"] {
  return rules
    .filter((rule) => rule.media === null || rule.media === media)
    .flatMap(({ selectors, declarations }) => {
      const fitting = selectors.filter((s) => fitsSelector(element, s)).map(specificity);
      return fitting.length === 0 ? [] : [{ weight: Math.max(...fitting), declarations }];
    })
    .sort((a, b) => a.weight - b.weight)
    .flatMap(({ declarations }) => declarations);
}

/** The CSS named colours. */
const NAMED = new Set(
  `aliceblue antiquewhite aqua aquamarine azure beige bisque black blanchedalmond blue blueviolet brown
  burlywood cadetblue chartreuse chocolate coral cornflowerblue cornsilk crimson cyan darkblue darkcyan
  darkgoldenrod darkgray darkgreen darkgrey darkkhaki darkmagenta darkolivegreen darkorange darkorchid
  darkred darksalmon darkseagreen darkslateblue darkslategray darkslategrey darkturquoise darkviolet
  deeppink deepskyblue dimgray dimgrey dodgerblue firebrick floralwhite forestgreen fuchsia gainsboro
  ghostwhite gold goldenrod gray green greenyellow grey honeydew hotpink indianred indigo ivory khaki
  lavender lavenderblush lawngreen lemonchiffon lightblue lightcoral lightcyan lightgoldenrodyellow
  lightgray lightgreen lightgrey lightpink lightsalmon lightseagreen lightskyblue lightslategray
  lightslategrey lightsteelblue lightyellow lime limegreen linen magenta maroon mediumaquamarine
  mediumblue mediumorchid mediumpurple mediumseagreen mediumslateblue mediumspringgreen mediumturquoise
  mediumvioletred midnightblue mintcream mistyrose moccasin navajowhite navy oldlace olive olivedrab
  orange orangered orchid palegoldenrod palegreen paleturquoise palevioletred papayawhip peachpuff peru
  pink plum powderblue purple rebeccapurple red rosybrown royalblue saddlebrown salmon sandybrown
  seagreen seashell sienna silver skyblue slateblue slategray slategrey snow springgreen steelblue tan
  teal thistle tomato turquoise violet wheat white whitesmoke yellow yellowgreen`.split(/\s+/),
);

/** The literal colours in a value: hex, a colour function or a colour name. Custom property names do not count. */
export function literalColours(value: string): string[] {
  const rest = value.replace(/--[\w-]+/g, " ");
  return [
    ...(rest.match(/#[0-9a-f]+/g) ?? []),
    ...(rest.match(/(?<![\w-])(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch|color)\(/g) ?? []),
    ...(rest.match(/[a-z][a-z-]*/g) ?? []).filter((word) => NAMED.has(word)),
  ];
}

/** The WCAG contrast ratio of two colours in the form `#rrggbb`, from 1 to 21. */
export function contrastRatio(a: string, b: string): number {
  const luminance = (hex: string): number => {
    const [red = NaN, green = NaN, blue = NaN] = [1, 3, 5].map((i) => {
      const channel = Number.parseInt(hex.slice(i, i + 2), 16) / 255;
      return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
  };
  const [x, y] = [luminance(a), luminance(b)];
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}
