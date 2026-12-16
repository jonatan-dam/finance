// The only way text gets into a page (SPEC § Pages; plan D6). `html` escapes every interpolated string;
// only markup that `html` itself made is passed on unchanged. No other file joins markup.

const ENTITIES: Readonly<Record<string, string>> = {
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
  "'": "&#39;",
};
/** The five characters that mean something in markup; \x22 and \x27 are the two quotes. */
const SPECIAL = /[&<>\x22\x27]/g;

/** Safe markup. Made only by `html`. */
class Markup {
  readonly #text: string;

  constructor(text: string) {
    this.#text = text;
  }

  toString(): string {
    return this.#text;
  }
}
export type Html = Markup;

type Part = string | Html | readonly Html[];

function rendered(part: Part): string {
  if (typeof part === "string") return part.replace(SPECIAL, (c) => ENTITIES[c] ?? "");
  return part instanceof Markup ? part.toString() : part.map(String).join("");
}

/** Markup with every interpolated string escaped, for text and for double-quoted attribute values. */
export function html(markup: TemplateStringsArray, ...parts: readonly Part[]): Html {
  return new Markup(
    markup.map((text, i) => `${text}${i < parts.length ? rendered(parts[i] ?? "") : ""}`).join(""),
  );
}

export const NOTHING: Html = html``;

/** A complete page. With `csrf`, the token of the session, it has the logout form. */
export function document(title: string, csrf: string | null, body: Html): string {
  const logout =
    csrf === null
      ? NOTHING
      : html`<form method="post" action="/logout"><input type="hidden" name="csrf" value="${csrf}"><button>Log out</button></form>`;
  return html`<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title}</title>
<link rel="stylesheet" href="/style.css">
</head>
<body>
<header><p>Planner</p>${logout}</header>
<main>
<h1>${title}</h1>
${body}
</main>
</body>
</html>
`.toString();
}
