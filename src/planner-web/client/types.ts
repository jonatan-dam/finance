// Browser-side types of the planner page's client scripts (src/planner-web/SPEC.md § Interactive pages,
// Client scripts; T039). Types only. The client code uses no DOM library types: these small structural
// interfaces describe the part of the browser it uses. A real `document`, `fetch` and `Response`
// satisfy them, and the tests pass a fake DOM written against them. They leave out HTML-string
// setters, inline presentation, event-handler properties and the like on purpose (SPEC W48).

/** An `input`, `change` or `submit` event, as the client reads it. */
export interface EventLike {
  readonly type: string;
  /** The element the event happened on (an input of the form, or the form); events bubble to the form. */
  readonly target: ElementLike | null;
}

/** An HTML or SVG element. Text is set with `textContent` only. */
export interface ElementLike {
  /** Upper case for HTML elements in a browser (`DIV`), as created for SVG elements (`rect`). */
  readonly tagName: string;
  textContent: string | null;
  readonly parentElement: ElementLike | null;
  readonly nextElementSibling: ElementLike | null;
  /** The child elements, without text. */
  readonly children: ArrayLike<ElementLike>;
  getAttribute(name: string): string | null;
  hasAttribute(name: string): boolean;
  setAttribute(name: string, value: string): void;
  removeAttribute(name: string): void;
  querySelector(selectors: string): ElementLike | null;
  querySelectorAll(selectors: string): ArrayLike<ElementLike>;
  append(...nodes: ElementLike[]): void;
  replaceChildren(...nodes: ElementLike[]): void;
  after(...nodes: ElementLike[]): void;
  remove(): void;
  addEventListener(type: string, listener: (event: EventLike) => void): void;
}

/** A `form` element. */
export type FormLike = ElementLike;

/** The page's document. */
export interface DocumentLike {
  getElementById(id: string): ElementLike | null;
  querySelector(selectors: string): ElementLike | null;
  createElement(tagName: string): ElementLike;
  /** Used with the SVG namespace only. */
  createElementNS(namespace: string, qualifiedName: string): ElementLike;
}

/** The options of every request the client sends. */
export type FetchInitLike = {
  readonly method: "GET" | "POST";
  /** For a POST: `content-type` (form-encoded) and `x-csrf-token`. */
  readonly headers?: Readonly<Record<string, string>>;
  /** For a POST: the form's fields, form-encoded. */
  readonly body?: string;
  readonly credentials: "same-origin";
  readonly cache: "no-store";
  readonly redirect: "error";
};

/** The part of a `Response` the client reads. The body is read once. */
export interface ResponseLike {
  readonly ok: boolean;
  readonly status: number;
  readonly headers: { get(name: string): string | null };
  text(): Promise<string>;
  json(): Promise<unknown>;
}

/** What the client takes from the browser; injected so tests need no browser. */
export type ClientEnv = {
  readonly document: DocumentLike;
  readonly fetch: (path: string, init: FetchInitLike) => Promise<ResponseLike>;
  readonly setTimeout: (run: () => void, ms: number) => unknown;
  readonly clearTimeout: (handle: unknown) => void;
  /** The form's fields, form-encoded in document order (`new URLSearchParams(new FormData(form))`). */
  readonly formBody: (form: FormLike) => string;
  /**
   * Calls the listener each time the page is about to be left (`beforeunload` of the window; T110).
   * Required in the SPEC. Optional here only until the entry file passes it (a W115 test checks this).
   */
  readonly addLeaveListener?: (listener: (event: LeaveEventLike) => void) => void;
};

/** A `beforeunload` event: the browser asks the user when it is prevented or has a return value (T110). */
export interface LeaveEventLike {
  preventDefault(): void;
  returnValue: unknown;
}
