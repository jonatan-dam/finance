// T003 golden test: period withholding against Skatteetaten's 2026 text-format wage tables, every
// line, tolerance zero (src/tax/SPEC.md § Acceptance criteria › Withholding (T003) › Period
// withholding (golden)). The zip is fetched by `pnpm golden:fetch` into .cache/golden/ and never
// committed; this test reads it, checks both pinned SHA-256 values, extracts the single entry with
// node:zlib and passes the text to parseWithholdingTables. Expected amounts come only from the file.
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- the golden test uses the public API of src/facts
import { getFact } from "../../src/facts/index.js";
// eslint-disable-next-line no-restricted-imports -- the golden test uses the public API of src/tax
import {
  type PayPeriod,
  parseWithholdingTables,
  periodWithholding,
  type WithholdingRules,
  withholdingRules,
} from "../../src/tax/index.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { readJson, repoPath } from "../helpers/json.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { m, ok, PERIODS, repoData, tableCard } from "../helpers/tax.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { zipEntries } from "../helpers/zip.js";

type PinnedSource = {
  name: string;
  url: string;
  sha256: string;
  entry: string;
  entry_sha256: string;
  income_year: number;
};

const ZIP_NAME = "alletabelleneienfiltilskatteetatenno.zip";
const manifest = readJson("tests/golden/sources.json") as { sources: PinnedSource[] };
const source = manifest.sources.find((s) => s.name === ZIP_NAME);
const relPath = `.cache/golden/${ZIP_NAME}`;
const zipPath = repoPath(relPath);
const present = existsSync(zipPath);
const inCI = Boolean(process.env.CI);
const SKIP_MESSAGE = `golden file missing: ${relPath}; run \`pnpm golden:fetch\` to download it`;

const sha256 = (b: Buffer): string => createHash("sha256").update(b).digest("hex");

describe("Golden: tests/golden/sources.json pins the 2026 zip and its text file", () => {
  it("has an entry with name, url, sha256 of the zip, entry name and entry sha256", () => {
    expect(source, `no source named ${ZIP_NAME}`).toBeDefined();
    expect(source?.sha256).toMatch(/^[0-9a-f]{64}$/);
    expect(source?.entry).toMatch(/\.txt$/);
    expect(source?.entry_sha256).toMatch(/^[0-9a-f]{64}$/);
    expect(source?.income_year).toBe(2026);
  });

  it("the url equals the URL in fact tax.text_tables.2026.url", () => {
    const value = getFact(repoData().facts, "tax.text_tables.2026.url").value;
    const url = /^https:\/\/\S+\.zip/.exec(value)?.[0];
    expect(url).toBeDefined();
    expect(source?.url).toBe(url);
  });

  it(".cache/ stays ignored and nothing under it is tracked", () => {
    const ignore = readFileSync(repoPath(".gitignore"), "utf8").split(/\r?\n/);
    expect(ignore.some((l) => /^\/?\.cache\/?$/.test(l.trim()))).toBe(true);
    const tracked = execFileSync("git", ["ls-files", "--", ".cache"], {
      cwd: repoPath(""),
      encoding: "utf8",
    });
    expect(tracked.trim()).toBe("");
  });
});

// ---- The file (fetched, never committed) ----

type Line = { table: string; period: PayPeriod; basis: number; amount: number };
type Mismatch = {
  table: string;
  period: PayPeriod;
  gross: number;
  expected: string;
  actual: string;
};

type Golden = { text: string; lines: Line[]; series: Map<string, Line[]> };
let golden: Golden | undefined;

/** Reads the zip, checks both checksums, extracts the text and splits it into lines (test oracle). */
function load(): Golden {
  if (golden !== undefined) return golden;
  if (source === undefined) throw new Error(`tests/golden/sources.json has no ${ZIP_NAME}`);
  const zip = readFileSync(zipPath);
  expect(sha256(zip), `SHA-256 of ${relPath}`).toBe(source.sha256);
  const entries = zipEntries(zip);
  expect(entries.map((e) => e.name)).toEqual([source.entry]);
  const data = entries[0]?.data ?? Buffer.alloc(0);
  expect(sha256(data), `SHA-256 of ${source.entry}`).toBe(source.entry_sha256);
  const text = data.toString("latin1");
  const raw = text.split("\n");
  if (raw[raw.length - 1] === "") raw.pop();
  const lines: Line[] = raw.map((l, i) => {
    const s = l.endsWith("\r") ? l.slice(0, -1) : l;
    if (!/^[0-9]{18}$/.test(s))
      throw new Error(`golden oracle: line ${String(i + 1)} is not 18 digits`);
    const period = PERIODS[Number(s.slice(4, 5)) - 1];
    if (period === undefined || s.slice(5, 6) !== "0")
      throw new Error(`golden oracle: line ${String(i + 1)} has an unexpected period or type code`);
    return {
      table: s.slice(0, 4),
      period,
      basis: Number(s.slice(6, 12)) * 100,
      amount: Number(s.slice(12, 18)) * 100,
    };
  });
  const series = new Map<string, Line[]>();
  for (const l of lines) {
    const key = `${l.table}/${l.period}`;
    const list = series.get(key) ?? [];
    list.push(l);
    series.set(key, list);
  }
  for (const list of series.values()) list.sort((a, b) => a.basis - b.basis);
  golden = { text, lines, series };
  return golden;
}

let cachedRules: WithholdingRules | undefined;
function rules(): WithholdingRules {
  if (cachedRules === undefined) {
    const g = load();
    const tables = ok(parseWithholdingTables(g.text, source?.income_year ?? 0));
    cachedRules = ok(withholdingRules(repoData(), source?.income_year ?? 0, tables));
  }
  return cachedRules;
}

const krone = (oreAmount: number): string => (oreAmount / 100).toFixed(2);
const show = (r: unknown): string => JSON.stringify(r);

/** Fails with the SPEC's mismatch report: lines compared, mismatches, the first 20. */
function expectNoMismatch(what: string, compared: number, mismatches: readonly Mismatch[]): void {
  expect(compared, `${what}: compared zero lines`).toBeGreaterThan(0);
  const first = mismatches
    .slice(0, 20)
    .map(
      (x) =>
        `  table ${x.table} ${x.period} gross ${krone(x.gross)}: expected ${x.expected}, actual ${x.actual}`,
    )
    .join("\n");
  expect(
    mismatches.length,
    `${what}: ${String(compared)} lines compared, ${String(mismatches.length)} mismatches; first 20:\n${first}`,
  ).toBe(0);
}

const TIMEOUT = 600_000;

describe.skipIf(!present && !inCI)(
  "Golden: 2026 text-format wage tables, every line, tolerance zero",
  () => {
    it("the file is present (CI must run pnpm golden:fetch first)", () => {
      expect(present, `${relPath} is missing; CI always fetches it with pnpm golden:fetch`).toBe(
        true,
      );
    });

    it("the zip and its single text entry match both pinned SHA-256 values", () => {
      expect(load().lines.length).toBeGreaterThan(0);
    });

    it(
      "the whole file parses with ok: true, no filter",
      () => {
        const g = load();
        const parsed = parseWithholdingTables(g.text, source?.income_year ?? 0);
        expect(parsed.ok, parsed.ok ? "" : show(parsed.error)).toBe(true);
      },
      TIMEOUT,
    );

    it(
      "every PayPeriod has lines in the file",
      () => {
        const periods = new Set(load().lines.map((l) => l.period));
        for (const p of PERIODS) expect(periods.has(p), `no line for ${p}`).toBe(true);
      },
      TIMEOUT,
    );

    it(
      "every line: gross = its basis gives its amount, lineBasis = its basis, capped false",
      () => {
        const g = load();
        const r = rules();
        const mismatches: Mismatch[] = [];
        let compared = 0;
        for (const l of g.lines) {
          const result = periodWithholding(r, tableCard(l.table), l.period, m(l.basis));
          compared++;
          const good =
            result.ok &&
            result.value.amount === l.amount &&
            result.value.basis.lineBasis === l.basis &&
            !result.value.basis.capped;
          if (!good)
            mismatches.push({
              table: l.table,
              period: l.period,
              gross: l.basis,
              expected: `amount ${krone(l.amount)} line ${krone(l.basis)} uncapped`,
              actual: show(result),
            });
        }
        const tables = new Set(g.lines.map((l) => l.table));
        console.log(
          `golden withholding 2026: ${String(compared)} lines, ${String(g.series.size)} series, ${String(tables.size)} tables compared`,
        );
        expectNoMismatch("every line", compared, mismatches);
      },
      TIMEOUT,
    );

    it(
      "every line but the first of its series: gross = previous basis + 1 øre uses this line",
      () => {
        const g = load();
        const r = rules();
        const mismatches: Mismatch[] = [];
        let compared = 0;
        for (const list of g.series.values()) {
          for (let i = 1; i < list.length; i++) {
            const prev = list[i - 1] as Line;
            const l = list[i] as Line;
            const gross = prev.basis + 1;
            const amount = Math.min(l.amount, Math.floor(gross / 100) * 100);
            const result = periodWithholding(r, tableCard(l.table), l.period, m(gross));
            compared++;
            if (
              !(
                result.ok &&
                result.value.amount === amount &&
                result.value.basis.lineBasis === l.basis
              )
            )
              mismatches.push({
                table: l.table,
                period: l.period,
                gross,
                expected: `amount ${krone(amount)} line ${krone(l.basis)}`,
                actual: show(result),
              });
          }
        }
        expectNoMismatch("previous basis + 1 øre", compared, mismatches);
      },
      TIMEOUT,
    );

    it(
      "every series: gross = highest basis + 1 øre gives above-table with that highestBasis",
      () => {
        const g = load();
        const r = rules();
        const mismatches: Mismatch[] = [];
        let compared = 0;
        for (const list of g.series.values()) {
          const top = list[list.length - 1] as Line;
          const result = periodWithholding(r, tableCard(top.table), top.period, m(top.basis + 1));
          const expected = {
            kind: "above-table",
            tableNumber: top.table,
            period: top.period,
            highestBasis: top.basis,
          };
          compared++;
          if (result.ok || show(result.error) !== show(expected))
            mismatches.push({
              table: top.table,
              period: top.period,
              gross: top.basis + 1,
              expected: show(expected),
              actual: show(result),
            });
        }
        expectNoMismatch("highest basis + 1 øre", compared, mismatches);
      },
      TIMEOUT,
    );

    it(
      'tables 0100 and 0101: "4-days", "3-days", "2-days", "1-day" give no-period-in-table',
      () => {
        const r = rules();
        const tables = new Set(load().lines.map((l) => l.table));
        for (const table of ["0100", "0101"]) {
          expect(tables.has(table), `table ${table} is in the file`).toBe(true);
          for (const period of ["4-days", "3-days", "2-days", "1-day"] as const) {
            expect(
              periodWithholding(r, tableCard(table), period, m(10_000)),
              `${table} ${period}`,
            ).toEqual({
              ok: false,
              error: { kind: "no-period-in-table", tableNumber: table, period },
            });
          }
        }
      },
      TIMEOUT,
    );
  },
);

// Locally without the file: one skipped test whose name is the message, and the message on stderr.
if (!present && !inCI) {
  console.warn(SKIP_MESSAGE);
  describe("Golden: skipped locally", () => {
    it.skip(SKIP_MESSAGE, () => undefined);
  });
}
