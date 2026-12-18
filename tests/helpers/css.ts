// A small strict reader for the app's one stylesheet, and the WCAG contrast ratio (T044). Test code only.
// It reads plain rules, also inside one level of `@media`. Nested rules and other at-rules throw, so that
// no declaration is missed without notice.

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
