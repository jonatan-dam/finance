// T044 planner-web: the one stylesheet (src/planner-web/SPEC.md § Scenario page, Layout, "Narrow screens"
// and "Light and dark mode"; the stylesheet part of W80, and W81). The colours are design constants: the
// tests read them from the stylesheet and calculate the contrast ratios, they state no colour.
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  contrastRatio,
  type CssRule,
  literalColours,
  parseCss,
  valuesOf,
} from "../../tests/helpers/css.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { get, setUp } from "../../tests/helpers/planner-web.js";

/** The rules of the stylesheet as the app serves it. */
async function stylesheet(): Promise<CssRule[]> {
  const response = await get(setUp(), "/style.css");
  expect(response.status).toBe(200);
  return parseCss(response.body);
}

describe("W80 narrow screens", () => {
  it.each([".table-scroll", "[data-preview-body]"])(
    "%s scrolls sideways by itself",
    async (selector) => {
      const values = valuesOf(await stylesheet(), selector, "overflow-x");
      expect([...new Set(values)]).toEqual(["auto"]);
    },
  );

  it("no rule has a width or min-width in px", async () => {
    const rules = await stylesheet();
    const inPx = rules.flatMap(({ selectors, declarations }) =>
      declarations
        .filter(([p, value]) => ["width", "min-width"].includes(p) && /\dpx\b/.test(value))
        .map((declaration) => [selectors.join(", "), ...declaration]),
    );
    expect(inPx).toEqual([]);
    // Guard against a stylesheet that was not read: `table` has a width.
    expect(valuesOf(rules, "table", "width")).not.toEqual([]);
  });
});

/** The colour properties of § Layout, with the lowest contrast against `--background`, if one is stated. */
const COLOURS: Readonly<Record<string, number | null>> = {
  "--background": null,
  "--text": 4.5,
  "--muted": 4.5,
  "--line": null,
  "--error": 4.5,
  "--baseline": 3,
  "--scenario": 3,
  "--limit": 3,
};
const MODES = [
  ["light", null],
  ["dark", "(prefers-color-scheme:dark)"],
] as const;

const isColourDefinition = ({ selectors }: CssRule, property: string): boolean =>
  selectors.join() === ":root" && Object.hasOwn(COLOURS, property);

/** The eight properties as `:root` defines them in one mode. */
function coloursOf(rules: readonly CssRule[], media: string | null): [string, string][] {
  return rules
    .filter((rule) => rule.media === media)
    .flatMap((rule) =>
      rule.declarations
        .filter(([property]) => isColourDefinition(rule, property))
        .map(([property, value]): [string, string] => [property, value]),
    );
}

describe("W81 light and dark mode", () => {
  it.each(MODES)(
    "%s: the eight colours are defined once in :root, each as # and six hex digits",
    async (_mode, media) => {
      const colours = coloursOf(await stylesheet(), media);
      expect(colours.map(([property]) => property).sort()).toEqual(Object.keys(COLOURS).sort());
      for (const [property, value] of colours) expect(value, property).toMatch(/^#[0-9a-f]{6}$/);
    },
  );

  it("no rule has a literal colour, apart from the definitions of the eight colours", async () => {
    const literal = (await stylesheet()).flatMap((rule) =>
      rule.declarations
        .filter(([property]) => !isColourDefinition(rule, property))
        .flatMap(([property, value]) =>
          literalColours(value).map((colour) => [rule.selectors.join(", "), property, colour]),
        ),
    );
    expect(literal).toEqual([]);
  });

  it.each(MODES)("%s: the contrast ratios against --background hold", async (_mode, media) => {
    // Known values of the WCAG formula, so that a wrong calculation cannot pass the colours.
    expect(contrastRatio("#000000", "#ffffff")).toBeCloseTo(21, 5);
    expect(contrastRatio("#777777", "#ffffff")).toBeCloseTo(4.48, 2);

    const colours = new Map(coloursOf(await stylesheet(), media));
    const background = colours.get("--background") ?? "";
    for (const [property, lowest] of Object.entries(COLOURS))
      if (lowest !== null)
        expect(
          contrastRatio(colours.get(property) ?? "", background),
          `${property} on --background`,
        ).toBeGreaterThanOrEqual(lowest);
  });

  it.each(["body", "input"])("%s uses --background and --text", async (selector) => {
    const rules = await stylesheet();
    const background = [
      ...valuesOf(rules, selector, "background"),
      ...valuesOf(rules, selector, "background-color"),
    ];
    expect(background).toEqual(["var(--background)"]);
    expect(valuesOf(rules, selector, "color")).toEqual(["var(--text)"]);
  });

  it("a placeholder uses --muted", async () => {
    const colours = (await stylesheet())
      .filter((rule) => rule.selectors.some((s) => s.endsWith("::placeholder")))
      .flatMap((rule) => rule.declarations.filter(([p]) => p === "color").map(([, v]) => v));
    expect(colours).toEqual(["var(--muted)"]);
  });

  it("every one of the eight colours is used, and no custom property that is not defined", async () => {
    const rules = await stylesheet();
    const declarations = rules.flatMap((rule) => rule.declarations);
    const used = new Set(
      declarations.flatMap(([, value]) =>
        [...value.matchAll(/var\(\s*(--[\w-]+)/g)].map(([, name]) => name ?? ""),
      ),
    );
    const defined = new Set(declarations.flatMap(([p]) => (p.startsWith("--") ? [p] : [])));
    expect(Object.keys(COLOURS).filter((name) => !used.has(name))).toEqual([]);
    expect([...used].filter((name) => !defined.has(name))).toEqual([]);
  });

  it("color-scheme stays light dark, for the browser's own controls", async () => {
    expect(valuesOf(await stylesheet(), ":root", "color-scheme")).toEqual(["light dark"]);
  });
});
