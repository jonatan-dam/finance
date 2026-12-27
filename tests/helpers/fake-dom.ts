// A small fake DOM for the planner page's client tests (src/planner-web/SPEC.md § Interactive pages; T039).
// Test code only, no browser and no dependency. It implements the structural interfaces of
// src/planner-web/client/types.ts the way a browser does, and records what the client does to it:
// - every `setAttribute` and `removeAttribute` call, by name;
// - elements are sealed, so assigning any property that the interfaces do not have (`innerHTML`,
//   `onclick`, `hidden`, `id`, `className`, ...) throws a TypeError in the client's strict-mode code,
//   and `element.style` is undefined;
// - text is a child node of its own, so the tests can list every text node.
// Selectors: type, `*`, `#id`, `.class`, `[attr]`, `[attr="value"]` (any quotes), compounds of these,
// the descendant and `>` combinators and selector lists. Anything else throws, so a test never passes
// on a selector the fake does not understand.

export const SVG_NS = "http://www.w3.org/2000/svg";
export const HTML_NS = "http://www.w3.org/1999/xhtml";

export type FakeEvent = { readonly type: string; readonly target: FakeElement | null };
type Listener = (event: FakeEvent) => void;

/** A text node. */
export class FakeText {
  readonly data: string;
  parent: FakeElement | null = null;
  constructor(data: string) {
    this.data = data;
  }

  get textContent(): string {
    return this.data;
  }
}

export type FakeNode = FakeElement | FakeText;

/** What the client did, over the whole document. */
export type DomRecord = {
  readonly set: { readonly element: FakeElement; readonly name: string; readonly value: string }[];
  readonly removed: { readonly element: FakeElement; readonly name: string }[];
  readonly created: { readonly namespace: string; readonly name: string }[];
  /** Elements taken out of their place: removed, replaced or moved (T046). */
  readonly detached: FakeElement[];
};

export class FakeElement {
  readonly localName: string;
  readonly namespace: string;
  readonly attrs = new Map<string, string>();
  readonly nodes: FakeNode[] = [];
  parent: FakeElement | null = null;
  /** The current value of a form control (the `value` attribute at first). Test use only. */
  value: string;
  readonly #listeners: { type: string; listener: Listener }[] = [];
  readonly #record: DomRecord;

  constructor(
    record: DomRecord,
    namespace: string,
    name: string,
    attrs: Readonly<Record<string, string>> = {},
  ) {
    this.#record = record;
    this.namespace = namespace;
    this.localName = name;
    for (const [key, value] of Object.entries(attrs)) this.attrs.set(key, value);
    this.value = attrs.value ?? "";
    Object.seal(this);
  }

  get tagName(): string {
    return this.namespace === HTML_NS ? this.localName.toUpperCase() : this.localName;
  }

  get textContent(): string {
    return this.nodes.map((n) => (n instanceof FakeText ? n.data : n.textContent)).join("");
  }

  set textContent(text: string | null) {
    this.#detachAll();
    if (text !== null && text !== "") this.#adopt(new FakeText(text), this.nodes.length);
  }

  get parentElement(): FakeElement | null {
    return this.parent;
  }

  get children(): FakeElement[] {
    return this.nodes.filter((n): n is FakeElement => n instanceof FakeElement);
  }

  get nextElementSibling(): FakeElement | null {
    const siblings = this.parent?.children ?? [];
    return siblings[siblings.indexOf(this) + 1] ?? null;
  }

  get childNodes(): FakeNode[] {
    return [...this.nodes];
  }

  get firstElementChild(): FakeElement | null {
    return this.children[0] ?? null;
  }

  get lastElementChild(): FakeElement | null {
    return this.children.at(-1) ?? null;
  }

  get previousElementSibling(): FakeElement | null {
    const siblings = this.parent?.children ?? [];
    return siblings[siblings.indexOf(this) - 1] ?? null;
  }

  contains(other: FakeElement | null): boolean {
    for (let e = other; e !== null; e = e.parent) if (e === this) return true;
    return false;
  }

  closest(selectors: string): FakeElement | null {
    const list = parseSelectorList(selectors);
    const fits = (e: FakeElement): boolean => list.some((s) => matches(e, s));
    if (fits(this)) return this;
    for (let e = this.parent; e !== null; e = e.parent) if (fits(e)) return e;
    return null;
  }

  /** A copy without listeners, as in a browser. Its attributes do not count as set by the client. */
  cloneNode(deep = false): FakeElement {
    const attrs = Object.fromEntries(this.attrs);
    const copy = new FakeElement(this.#record, this.namespace, this.localName, attrs);
    if (deep)
      for (const node of this.nodes) {
        const child = node instanceof FakeText ? new FakeText(node.data) : node.cloneNode(true);
        copy.#adopt(child, copy.nodes.length);
      }
    return copy;
  }

  getAttribute(name: string): string | null {
    return this.attrs.get(name) ?? null;
  }

  hasAttribute(name: string): boolean {
    return this.attrs.has(name);
  }

  setAttribute(name: string, value: string): void {
    this.#record.set.push({ element: this, name, value });
    this.attrs.set(name, value);
  }

  removeAttribute(name: string): void {
    this.#record.removed.push({ element: this, name });
    this.attrs.delete(name);
  }

  /** Every element below this one, in document order. */
  descendants(): FakeElement[] {
    return this.children.flatMap((c) => [c, ...c.descendants()]);
  }

  /** Every text node below this one, in document order. */
  texts(): string[] {
    return this.nodes.flatMap((n) => (n instanceof FakeText ? [n.data] : n.texts()));
  }

  querySelectorAll(selectors: string): FakeElement[] {
    const list = parseSelectorList(selectors);
    return this.descendants().filter((e) => list.some((s) => matches(e, s)));
  }

  querySelector(selectors: string): FakeElement | null {
    return this.querySelectorAll(selectors)[0] ?? null;
  }

  append(...nodes: FakeElement[]): void {
    for (const node of nodes) this.#adopt(node, this.nodes.length);
  }

  replaceChildren(...nodes: FakeElement[]): void {
    this.#detachAll();
    this.append(...nodes);
  }

  after(...nodes: FakeElement[]): void {
    const parent = this.parent;
    if (parent === null) throw new Error("fake DOM: after() on an element without a parent");
    const moving = nodes.filter((node) => node !== this);
    for (const node of moving) node.remove();
    let at = parent.nodes.indexOf(this) + 1;
    for (const node of moving) {
      parent.#adopt(node, at);
      at += 1;
    }
  }

  before(...nodes: FakeElement[]): void {
    const parent = this.parent;
    if (parent === null) throw new Error("fake DOM: before() on an element without a parent");
    const moving = nodes.filter((node) => node !== this);
    for (const node of moving) node.remove();
    for (const node of moving) parent.#adopt(node, parent.nodes.indexOf(this));
  }

  replaceWith(...nodes: FakeElement[]): void {
    this.before(...nodes);
    if (!nodes.includes(this)) this.remove();
  }

  remove(): void {
    const parent = this.parent;
    if (parent === null) return;
    this.#record.detached.push(this);
    parent.nodes.splice(parent.nodes.indexOf(this), 1);
    this.parent = null;
  }

  addEventListener(type: string, listener: Listener): void {
    this.#listeners.push({ type, listener });
  }

  /** Calls this element's listeners for the event (test use; bubbling is done by `fire`). */
  notify(event: FakeEvent): void {
    for (const l of this.#listeners) if (l.type === event.type) l.listener(event);
  }

  #detachAll(): void {
    for (const node of this.nodes) {
      if (node instanceof FakeElement) this.#record.detached.push(node);
      node.parent = null;
    }
    this.nodes.length = 0;
  }

  #adopt(node: FakeNode, at: number): void {
    if (node instanceof FakeElement) {
      if (node === this) throw new Error("fake DOM: an element cannot contain itself");
      for (let p = this.parent; p !== null; p = p.parent)
        if (p === node) throw new Error("fake DOM: an element cannot contain itself");
      node.remove();
    } else if (node.parent !== null) node.parent.nodes.splice(node.parent.nodes.indexOf(node), 1);
    node.parent = this;
    this.nodes.splice(at, 0, node);
  }
}

// ---- Selectors ----

type Compound = {
  readonly tag: string | null;
  readonly id: string | null;
  readonly classes: readonly string[];
  readonly attrs: readonly { readonly name: string; readonly value: string | null }[];
};
type Step = { readonly compound: Compound; readonly combinator: " " | ">" | null };

const COMPOUND =
  /^(\*|[a-zA-Z][\w-]*)?((?:#[\w-]+|\.[\w-]+|\[\s*[\w-]+\s*(?:=\s*(?:"[^"]*"|'[^']*'|[\w-]+)\s*)?\])*)$/;
const PART = /#([\w-]+)|\.([\w-]+)|\[\s*([\w-]+)\s*(?:=\s*(?:"([^"]*)"|'([^']*)'|([\w-]+))\s*)?\]/g;

function parseCompound(text: string, whole: string): Compound {
  const m = COMPOUND.exec(text);
  if (m === null || text === "") throw new Error(`fake DOM: unsupported selector ${whole}`);
  const tag = m[1] === undefined || m[1] === "*" ? null : m[1].toLowerCase();
  let id: string | null = null;
  const classes: string[] = [];
  const attrs: { name: string; value: string | null }[] = [];
  for (const p of (m[2] ?? "").matchAll(PART)) {
    if (p[1] !== undefined) id = p[1];
    else if (p[2] !== undefined) classes.push(p[2]);
    else if (p[3] !== undefined) attrs.push({ name: p[3], value: p[4] ?? p[5] ?? p[6] ?? null });
  }
  return { tag, id, classes, attrs };
}

function parseSelector(text: string): Step[] {
  const tokens = text
    .trim()
    .replace(/\s*>\s*/g, " > ")
    .split(/\s+(?=(?:[^"']*["'][^"']*["'])*[^"']*$)/);
  const steps: Step[] = [];
  let combinator: " " | ">" | null = null;
  for (const token of tokens) {
    if (token === ">") {
      if (combinator !== " " || steps.length === 0)
        throw new Error(`fake DOM: unsupported selector ${text}`);
      combinator = ">";
      continue;
    }
    steps.push({
      compound: parseCompound(token, text),
      combinator: steps.length ? combinator : null,
    });
    combinator = " ";
  }
  if (steps.length === 0 || combinator === ">") throw new Error(`fake DOM: bad selector ${text}`);
  return steps;
}

function parseSelectorList(text: string): Step[][] {
  return text.split(",").map(parseSelector);
}

function matchesCompound(e: FakeElement, c: Compound): boolean {
  if (c.tag !== null && e.localName.toLowerCase() !== c.tag) return false;
  if (c.id !== null && e.getAttribute("id") !== c.id) return false;
  const classes = (e.getAttribute("class") ?? "").split(/\s+/);
  if (!c.classes.every((k) => classes.includes(k))) return false;
  return c.attrs.every((a) =>
    a.value === null ? e.hasAttribute(a.name) : e.getAttribute(a.name) === a.value,
  );
}

function matches(e: FakeElement, steps: readonly Step[]): boolean {
  const last = steps.at(-1);
  if (last === undefined || !matchesCompound(e, last.compound)) return false;
  if (steps.length === 1) return true;
  const rest = steps.slice(0, -1);
  if (last.combinator === ">") return e.parent !== null && matches(e.parent, rest);
  for (let p = e.parent; p !== null; p = p.parent) if (matches(p, rest)) return true;
  return false;
}

// ---- Document ----

/** A tree given as [tag, attributes, ...children]; a string child is a text node. */
export type Tree = readonly [string, Readonly<Record<string, string>>, ...(Tree | string)[]];

export class FakeDocument {
  readonly record: DomRecord = { set: [], removed: [], created: [], detached: [] };
  readonly documentElement: FakeElement;

  constructor(tree: Tree) {
    this.documentElement = this.build(tree);
    Object.seal(this);
  }

  /** Builds elements without recording them as the client's work. */
  build([name, attrs, ...children]: Tree, inside: string = HTML_NS): FakeElement {
    const namespace = name === "svg" ? SVG_NS : inside;
    const element = new FakeElement(this.record, namespace, name, attrs);
    for (const child of children)
      if (typeof child === "string")
        element.nodes.push(Object.assign(new FakeText(child), { parent: element }));
      else element.append(this.build(child, namespace));
    return element;
  }

  getElementById(id: string): FakeElement | null {
    const all = [this.documentElement, ...this.documentElement.descendants()];
    return all.find((e) => e.getAttribute("id") === id) ?? null;
  }

  querySelector(selectors: string): FakeElement | null {
    const list = parseSelectorList(selectors);
    const all = [this.documentElement, ...this.documentElement.descendants()];
    return all.find((e) => list.some((s) => matches(e, s))) ?? null;
  }

  createElement(tagName: string): FakeElement {
    this.record.created.push({ namespace: HTML_NS, name: tagName });
    return new FakeElement(this.record, HTML_NS, tagName.toLowerCase());
  }

  createElementNS(namespace: string, qualifiedName: string): FakeElement {
    this.record.created.push({ namespace, name: qualifiedName });
    return new FakeElement(this.record, namespace, qualifiedName);
  }

  /** Every element with this attribute value. */
  all(selectors: string): FakeElement[] {
    const list = parseSelectorList(selectors);
    const all = [this.documentElement, ...this.documentElement.descendants()];
    return all.filter((e) => list.some((s) => matches(e, s)));
  }

  /** The one element for the selector; throws when there is not exactly one. */
  one(selectors: string): FakeElement {
    const found = this.all(selectors);
    const [only] = found;
    if (only === undefined || found.length > 1)
      throw new Error(`fake DOM: expected one ${selectors}, found ${String(found.length)}`);
    return only;
  }
}

/** Dispatches a bubbling event on `target`, as typing in or changing a control or submitting a form does. */
export function fire(target: FakeElement, type: "input" | "change" | "submit"): void {
  const event: FakeEvent = { type, target };
  for (let e: FakeElement | null = target; e !== null; e = e.parent) e.notify(event);
}

// ---- Leaving the page (T110) ----

/** The browser's `beforeunload` event as the client sees it. */
type LeaveEvent = { preventDefault(): void; returnValue: unknown };
export type Leaving = "asks" | "does not ask";

/** A `beforeunload` event that records what the client does with it. Sealed, as the elements are. */
class FakeLeaveEvent implements LeaveEvent {
  #prevented = 0;
  readonly #values: unknown[] = [];

  constructor() {
    Object.seal(this);
  }

  preventDefault(): void {
    this.#prevented += 1;
  }

  /** The empty string at first, as in a browser. */
  get returnValue(): unknown {
    return this.#values.length === 0 ? "" : this.#values.at(-1);
  }

  set returnValue(value: unknown) {
    this.#values.push(value);
  }

  /** Asks: `preventDefault()` and `returnValue = true`. Does not ask: neither. Anything else throws. */
  outcome(): Leaving {
    if (this.#prevented > 0 && this.returnValue === true) return "asks";
    if (this.#prevented === 0 && this.#values.length === 0) return "does not ask";
    throw new Error(
      `the client did only a part of asking: preventDefault() ${String(this.#prevented)} times, ` +
        `returnValue set to ${JSON.stringify(this.#values)}`,
    );
  }
}

/** A fake `addLeaveListener`, and the leavings of the page. */
export class FakeLeave {
  readonly listeners: ((event: LeaveEvent) => void)[] = [];

  readonly addLeaveListener = (listener: (event: LeaveEvent) => void): void => {
    this.listeners.push(listener);
  };

  /** One leaving: calls the client's one listener with a new event. Throws when there is not exactly one. */
  leave(): Leaving {
    const [listener] = this.listeners;
    if (listener === undefined || this.listeners.length > 1)
      throw new Error(`expected one leave listener, found ${String(this.listeners.length)}`);
    const event = new FakeLeaveEvent();
    listener(event);
    return event.outcome();
  }
}

// ---- Clock and fetch ----

/** A fake clock for setTimeout and clearTimeout. */
export class FakeClock {
  now = 0;
  #next = 1;
  readonly #timers = new Map<number, { at: number; run: () => void }>();

  readonly setTimeout = (run: () => void, ms: number): unknown => {
    const handle = this.#next++;
    this.#timers.set(handle, { at: this.now + Math.max(0, ms), run });
    return handle;
  };

  readonly clearTimeout = (handle: unknown): void => {
    if (typeof handle === "number") this.#timers.delete(handle);
  };

  /** Moves the clock to `time`, running each due timer at its own time, in order. */
  advanceTo(time: number): void {
    for (;;) {
      const due = [...this.#timers.entries()]
        .filter(([, t]) => t.at <= time)
        .sort((a, b) => a[1].at - b[1].at || a[0] - b[0])[0];
      if (due === undefined) break;
      this.#timers.delete(due[0]);
      this.now = due[1].at;
      due[1].run();
    }
    this.now = time;
  }

  get pending(): number {
    return this.#timers.size;
  }
}

export type FetchInit = {
  readonly method: string;
  readonly headers?: Readonly<Record<string, string>>;
  readonly body?: string;
  readonly credentials: string;
  readonly cache: string;
  readonly redirect: string;
};

export type FakeResponse = {
  readonly ok: boolean;
  readonly status: number;
  readonly headers: { get(name: string): string | null };
  text(): Promise<string>;
  json(): Promise<unknown>;
};

/** One request the client sent, with the means to answer it. */
export type FetchCall = {
  readonly path: string;
  readonly init: FetchInit;
  /** The clock's time when it was sent. */
  readonly at: number;
  /** Answers with this body text, status and content type. */
  answer(body: string, status?: number, type?: string): void;
  /** Rejects, as `fetch` does when the network fails or a redirect is refused. */
  fail(): void;
};

export function fakeResponse(body: string, status: number, type: string): FakeResponse {
  let used = false;
  const read = (): string => {
    if (used) throw new TypeError("fake fetch: the body was already read");
    used = true;
    return body;
  };
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: { get: (name) => (name.toLowerCase() === "content-type" ? type : null) },
    text: () => Promise.resolve().then(read),
    json: () => Promise.resolve().then(() => JSON.parse(read()) as unknown),
  };
}

/** A fake `fetch` that keeps every request open until the test answers it. */
export class FakeFetch {
  readonly calls: FetchCall[] = [];
  readonly #clock: FakeClock;

  constructor(clock: FakeClock) {
    this.#clock = clock;
  }

  readonly fetch = (path: string, init: FetchInit): Promise<FakeResponse> =>
    new Promise((resolve, reject) => {
      this.calls.push({
        path,
        init,
        at: this.#clock.now,
        answer: (body, status = 200, type = "application/json; charset=utf-8") => {
          resolve(fakeResponse(body, status, type));
        },
        fail: () => {
          reject(new TypeError("Failed to fetch"));
        },
      });
    });
}

/** Lets every pending promise callback run (answers, their bodies and what the client does next). */
export async function settle(): Promise<void> {
  for (let i = 0; i < 5; i += 1) await new Promise<void>((resolve) => setImmediate(resolve));
}
