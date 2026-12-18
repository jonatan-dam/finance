// T044 planner-web: the one stylesheet (src/planner-web/SPEC.md § Scenario page, Layout, "Narrow screens"
// and "Light and dark mode"; the stylesheet part of W80, and W81). The colours are design constants: the
// tests read them from the stylesheet and calculate the contrast ratios, they state no colour. Amended by
// T045: two more colours (W81), and the rules for the badges and the bars (W90); and by T046: the rules for
// the marks and the bar of the live updates (W102).
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  contrastRatio,
  type CssRule,
  declarationsFor,
  literalColours,
  parseCss,
  valuesOf,
} from "../../tests/helpers/css.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { elements, parsePage } from "../../tests/helpers/html.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { get, setUp } from "../../tests/helpers/planner-web.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { byClass, only, shownPage } from "../../tests/helpers/planner-web-layout.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { changeA, changeO, nok } from "../../tests/helpers/planner.js";
import type { Change } from "../planner/index.js";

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
  "--pass": 4.5,
  "--unknown": 4.5,
};
const MODES = [
  ["light", null],
  ["dark", "(prefers-color-scheme:dark)"],
] as const;

const isColourDefinition = ({ selectors }: CssRule, property: string): boolean =>
  selectors.join() === ":root" && Object.hasOwn(COLOURS, property);

/** The ten properties as `:root` defines them in one mode. */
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
    "%s: the ten colours are defined once in :root, each as # and six hex digits",
    async (_mode, media) => {
      const colours = coloursOf(await stylesheet(), media);
      expect(colours.map(([property]) => property).sort()).toEqual(Object.keys(COLOURS).sort());
      for (const [property, value] of colours) expect(value, property).toMatch(/^#[0-9a-f]{6}$/);
    },
  );

  it("no rule has a literal colour, apart from the definitions of the ten colours", async () => {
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

  it("every one of the ten colours is used, and no custom property that is not defined", async () => {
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

/** The conditions under which the stylesheet has rules: none, and each `@media` condition. */
const conditions = (rules: readonly CssRule[]): (string | null)[] => [
  ...new Set([null, ...rules.map(({ media }) => media)]),
];

type Border = { readonly width: string; readonly style: string; readonly colour: string };

/** The border from the declarations for an element. Borders of single sides are not read, and throw. */
function borderOf(declarations: CssRule["declarations"]): Border {
  const border = { width: "medium", style: "none", colour: "currentcolor" };
  const set = (value: string): void => {
    for (const word of value.split(" "))
      if (/^(?:none|hidden|dotted|dashed|solid|double|groove|ridge|inset|outset)$/.test(word))
        border.style = word;
      else if (/^(?:\d*\.?\d+[a-z]*|thin|medium|thick)$/.test(word)) border.width = word;
      else border.colour = word;
  };
  for (const [property, value] of declarations) {
    if (property === "border")
      Object.assign(border, { width: "medium", style: "none", colour: "currentcolor" });
    if (/^border(?:-width|-style|-color)?$/.test(property)) set(value);
    else if (property.startsWith("border") && !property.endsWith("radius"))
      throw new Error(`cannot read ${property}; give a badge the same border on every side`);
  }
  return border;
}

/** The value that wins for one property, or null when no rule sets it. */
const valueIn = (declarations: CssRule["declarations"], property: string): string | null =>
  declarations.findLast(([p]) => p === property)?.[1] ?? null;

const LOAN = changeA({ id: "new-loan-1" });

describe("W90 the colours and sizes of the badges and bars", () => {
  /** The scenario's badge with each status, on a compare page. */
  const BADGES: readonly (readonly [string, readonly Change[], string, string])[] = [
    ["pass", [LOAN], "var(--pass)", "solid"],
    [
      "fail",
      [changeA({ id: "new-loan-1", otherSecuredDebt: nok(100_000) })],
      "var(--error)",
      "solid",
    ],
    ["unknown", [LOAN, changeO()], "var(--unknown)", "dashed"],
    [
      "not-applicable",
      [changeA({ id: "new-loan-1", propertyValue: null })],
      "var(--muted)",
      "solid",
    ],
  ];

  it.each(BADGES)(
    "the badge %s: its text and its border have the stated colour, its background is the page's",
    async (status, changes, colour, style) => {
      const [badge] = byClass((await shownPage({ changes })).root, `badge-${status}`);
      if (badge === undefined) throw new Error(`no badge ${status} on the page`);
      const rules = await stylesheet();
      for (const media of conditions(rules)) {
        const declarations = declarationsFor(rules, badge, media);
        const border = borderOf(declarations);
        expect(valueIn(declarations, "color"), String(media)).toBe(colour);
        expect(border.colour === "currentcolor" ? colour : border.colour).toBe(colour);
        expect(border.style).toBe(style);
        expect(border.width).not.toMatch(/^0/);
        for (const property of ["background", "background-color"])
          expect([null, "none", "transparent", "var(--background)"]).toContain(
            valueIn(declarations, property),
          );
      }
    },
  );

  it.each(MODES)(
    "%s: --limit has a contrast of at least 3 against --baseline and --scenario",
    async (_mode, media) => {
      const colours = new Map(coloursOf(await stylesheet(), media));
      for (const bar of ["--baseline", "--scenario"])
        expect(
          contrastRatio(colours.get("--limit") ?? "", colours.get(bar) ?? ""),
          `--limit on ${bar}`,
        ).toBeGreaterThanOrEqual(3);
    },
  );

  it("every svg that the server sends has width 100% and overflow visible", async () => {
    const rules = await stylesheet();
    const svgs = elements((await shownPage({ changes: [LOAN] })).root, "svg");
    expect(svgs.length).toBeGreaterThan(0);
    for (const svg of svgs)
      for (const media of conditions(rules)) {
        const declarations = declarationsFor(rules, svg, media);
        expect(valueIn(declarations, "width"), String(media)).toBe("100%");
        expect(valueIn(declarations, "overflow"), String(media)).toBe("visible");
      }
  });

  it("the parts of a bar have the colours of their classes", async () => {
    const rules = await stylesheet();
    const { root } = await shownPage({ changes: [LOAN] });
    const bar = only(
      elements(root).filter((e) => e.attrs.get("data-bar") === "scenario.lending.debt-to-income"),
      "scenario bar",
    );
    const other = only(
      elements(root).filter((e) => e.attrs.get("data-bar") === "baseline.lending.debt-to-income"),
      "baseline bar",
    );
    const colour = (within: typeof bar, className: string, property: string) =>
      valueIn(declarationsFor(rules, only(byClass(within, className), className)), property);
    expect(colour(other, "bar", "fill")).toBe("var(--baseline)");
    expect(colour(bar, "bar", "fill")).toBe("var(--scenario)");
    expect(colour(bar, "limit", "stroke")).toBe("var(--limit)");
    expect(colour(bar, "axis", "stroke")).toMatch(/^var\(--[a-z]+\)$/);
  });

  it("W102 the bar of the live updates stays at the bottom, on the page's background, with a border", async () => {
    const rules = await stylesheet();
    const bar = only(byClass((await shownPage()).root, "live-bar"), "live-bar");
    for (const media of conditions(rules)) {
      const declarations = declarationsFor(rules, bar, media);
      expect(valueIn(declarations, "position"), String(media)).toBe("sticky");
      expect(valueIn(declarations, "bottom"), String(media)).toBe("0");
      const background =
        valueIn(declarations, "background-color") ?? valueIn(declarations, "background");
      expect(background, String(media)).toBe("var(--background)");
      const top = declarations.filter(([property]) => property.startsWith("border-top"));
      expect(top.map(([, value]) => value).join(" "), String(media)).toContain("var(--line)");
    }
  });

  it("W102 a field that gets the focus stays clear of the bar: html has a scroll-padding-bottom", async () => {
    const values = valuesOf(await stylesheet(), "html", "scroll-padding-bottom");
    expect(values).toHaveLength(1);
    expect(Number.parseFloat(values[0] ?? "")).toBeGreaterThan(0);
  });

  it("W102 a mark has the normal font size and weight, also in a heading", async () => {
    const rules = await stylesheet();
    const marks = byClass((await shownPage()).root, "live-mark");
    expect(marks).toHaveLength(5);
    for (const mark of marks)
      for (const media of conditions(rules)) {
        const declarations = declarationsFor(rules, mark, media);
        expect(valueIn(declarations, "font-size"), String(media)).toBe("1rem");
        expect(valueIn(declarations, "font-weight"), String(media)).toMatch(/^(?:normal|400)$/);
      }
  });

  it("W102 nothing shows a mark or the bar while it has `hidden`", async () => {
    const rules = await stylesheet();
    const { root } = await shownPage();
    const hidden = [...byClass(root, "live-mark"), ...byClass(root, "live-bar")];
    expect(hidden).toHaveLength(6);
    for (const element of hidden) {
      expect(element.attrs.has("hidden")).toBe(true);
      // Any `display` of the app's own wins over the browser's rule for `hidden`.
      for (const media of conditions(rules))
        expect([null, "none"], String(media)).toContain(
          valueIn(declarationsFor(rules, element, media), "display"),
        );
    }
  });

  it("an svg of the client's charts keeps its own size", async () => {
    const rules = await stylesheet();
    const panel = parsePage(
      '<!doctype html><html><body><main><section id="preview" class="preview">' +
        '<div data-preview-body=""><svg role="img"></svg></div></section></main></body></html>',
    );
    const svg = only(elements(panel, "svg"), "svg");
    for (const media of conditions(rules)) {
      const declarations = declarationsFor(rules, svg, media);
      expect(valueIn(declarations, "max-width"), String(media)).toBe("100%");
      expect(valueIn(declarations, "width"), String(media)).toBeNull();
      expect(valueIn(declarations, "overflow"), String(media)).toBeNull();
    }
  });
});
