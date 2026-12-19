// Element helpers of the planner page's client scripts (src/planner-web/SPEC.md § Interactive pages,
// DOM rules; T039). Elements come only from `createElement` and `createElementNS` with the SVG
// namespace, text only from `textContent`, and attributes only from the SPEC's list.

import type { DocumentLike, ElementLike } from "./types.js";

/** The SVG namespace; the only URL in the client code. */
export const SVG_NS = "http://www.w3.org/2000/svg";

/** The attributes the client may set (SPEC § Client scripts, DOM rules). */
export type AllowedAttribute =
  | "class"
  | "id"
  | "role"
  | "aria-label"
  | "aria-labelledby"
  | "hidden"
  | "viewBox"
  | "x"
  | "y"
  | "x1"
  | "x2"
  | "y1"
  | "y2"
  | "width"
  | "height"
  | "data-key"
  | "data-side"
  // For the live updates (T046).
  | "aria-hidden"
  | "placeholder"
  | "data-bar"
  | "data-summary"
  | "data-edited";

export type Attributes = Partial<Readonly<Record<AllowedAttribute, string | number>>>;

/** The HTML elements the client builds. */
export type HtmlTag =
  | "div"
  | "h3"
  | "p"
  | "span"
  | "strong"
  | "ul"
  | "li"
  | "table"
  | "caption"
  | "thead"
  | "tbody"
  | "tr"
  | "th"
  | "td";

/** The SVG elements the client builds. */
export type SvgTag = "svg" | "g" | "rect" | "line" | "text" | "title";

function finish(
  element: ElementLike,
  attributes: Attributes,
  children: readonly (ElementLike | string)[],
): ElementLike {
  for (const [name, value] of Object.entries(attributes)) element.setAttribute(name, String(value));
  const text = children.filter((c): c is string => typeof c === "string");
  const elements = children.filter((c): c is ElementLike => typeof c !== "string");
  if (text.length > 0 && elements.length > 0)
    throw new TypeError("an element gets either text or elements");
  if (text.length > 0) element.textContent = text.join("");
  else if (elements.length > 0) element.append(...elements);
  return element;
}

/** An HTML element with these attributes and either text or child elements. */
export function html(
  doc: DocumentLike,
  tag: HtmlTag,
  attributes: Attributes = {},
  ...children: (ElementLike | string)[]
): ElementLike {
  return finish(doc.createElement(tag), attributes, children);
}

/** An SVG element with these attributes and either text or child elements. */
export function svg(
  doc: DocumentLike,
  tag: SvgTag,
  attributes: Attributes = {},
  ...children: (ElementLike | string)[]
): ElementLike {
  return finish(doc.createElementNS(SVG_NS, tag), attributes, children);
}
