// T002 facts: dueFacts and runFactsDue (src/facts/SPEC.md § facts:due; Acceptance criteria AC17, AC18
// of Facts (T002); the synthetic facts:due example with FACTS_TODAY=2030-03-01).
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { fact, factsDoc, fixtureDataDir, taxDoc, valueOf } from "../../tests/helpers/facts.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { repoPath, setAt, tempDir, writeFile } from "../../tests/helpers/json.js";
import type { DueItem } from "./index.js";
import { dueFacts, formatFactsIssues, loadData, runFactsDue } from "./index.js";

/** Due items without the tax file's path, which the SPEC does not fix beyond its year. */
function summary(items: readonly DueItem[]): string[] {
  return items.map((i) =>
    i.kind === "fact"
      ? `fact ${i.id} ${i.next_check} ${String(i.trigger)}`
      : `tax-year ${/(\d{4})\.json$/.exec(i.file)?.[1] ?? i.file} ${i.next_check}`,
  );
}

describe("AC17: dueFacts returns exactly the items with next_check ≤ today, sorted", () => {
  const data = () => valueOf(loadData(fixtureDataDir()));

  it("SPEC example, today 2030-03-01: tax 2031, then c.d, then a.b (e.f is not yet due)", () => {
    expect(summary(dueFacts(data(), "2030-03-01"))).toEqual([
      "tax-year 2031 2030-01-15",
      "fact c.d 2030-02-01 null",
      "fact a.b 2030-03-01 T",
    ]);
  });

  it("the tax-year item names its file", () => {
    const item = dueFacts(data(), "2030-03-01")[0];
    expect(item?.kind).toBe("tax-year");
    if (item?.kind === "tax-year") expect(item.file.endsWith("tax/2031.json")).toBe(true);
  });

  it("the boundary is inclusive: due on its next_check date, not the day before", () => {
    expect(summary(dueFacts(data(), "2030-01-14"))).toEqual([]);
    expect(summary(dueFacts(data(), "2030-01-15"))).toEqual(["tax-year 2031 2030-01-15"]);
    expect(summary(dueFacts(data(), "2030-03-02"))).toContain("fact e.f 2030-03-02 later");
  });

  it("items with next_check null are never due, however late today is", () => {
    const items = dueFacts(data(), "2999-12-31");
    expect(summary(items)).toEqual([
      "tax-year 2031 2030-01-15",
      "fact c.d 2030-02-01 null",
      "fact a.b 2030-03-01 T",
      "fact e.f 2030-03-02 later",
    ]);
  });

  it("ties on next_check are sorted by id, and tax files by file", () => {
    const dir = tempDir();
    writeFile(dir, "facts.json", {
      _synthetic: true,
      facts: [
        fact("zz.last", { next_check: "2030-02-01" }),
        fact("aa.first", { next_check: "2030-02-01" }),
        fact("mm.middle", { next_check: "2030-02-01", trigger: "M" }),
      ],
    });
    const y2031 = taxDoc(2031);
    setAt(y2031, "next_check", "2030-02-02");
    const y2032 = taxDoc(2031);
    setAt(y2032, "year", 2032);
    setAt(y2032, "next_check", "2030-02-02");
    writeFile(dir, "tax/2032.json", y2032);
    writeFile(dir, "tax/2031.json", y2031);
    expect(summary(dueFacts(valueOf(loadData(dir)), "2030-12-31"))).toEqual([
      "fact aa.first 2030-02-01 null",
      "fact mm.middle 2030-02-01 M",
      "fact zz.last 2030-02-01 null",
      "tax-year 2031 2030-02-02",
      "tax-year 2032 2030-02-02",
    ]);
  });

  it("an empty data set has nothing due", () => {
    const dir = tempDir();
    writeFile(dir, "facts.json", { _synthetic: true, facts: [] });
    writeFile(dir, "tax/2030.json", taxDoc(2030));
    expect(dueFacts(valueOf(loadData(dir)), "2999-12-31")).toEqual([]);
  });
});

// ---- runFactsDue ----

type Run = { code: number; out: string[]; err: string[] };

/** Runs runFactsDue and collects its output as lines (each call may print one or more lines). */
function run(
  dataDir: string,
  env: Record<string, string | undefined>,
  now = new Date("2000-01-01T00:00:00Z"),
): Run {
  const out: string[] = [];
  const err: string[] = [];
  const code = runFactsDue({
    dataDir,
    env,
    now: () => now,
    out: (line) => out.push(...line.replace(/\n$/, "").split("\n")),
    err: (line) => err.push(...line.replace(/\n$/, "").split("\n")),
  });
  return { code, out, err };
}

/**
 * The SPEC's output names tax files as `data/tax/<year>.json`. To compare golden strings exactly, these
 * runs use a data directory named `data`, given relative to the working directory, as the real
 * entry point does (SPEC-QUESTION recorded in the task file).
 */
const originalCwd = process.cwd();
function runInFixtureParent(env: Record<string, string | undefined>, now?: Date): Run {
  process.chdir(join(fixtureDataDir(), ".."));
  try {
    return run("data", env, now);
  } finally {
    process.chdir(originalCwd);
  }
}

afterEach(() => {
  process.chdir(originalCwd);
});

describe("AC18: runFactsDue prints the exact lines and returns 0", () => {
  it("golden: a due tax file, a due fact without trigger and a due fact with trigger (SPEC example)", () => {
    const r = runInFixtureParent({ FACTS_TODAY: "2030-03-01" });
    expect(r).toEqual({
      code: 0,
      out: [
        "facts due on 2030-03-01:",
        "- data/tax/2031.json (next_check 2030-01-15)",
        "- c.d (next_check 2030-02-01; no trigger)",
        "- a.b (next_check 2030-03-01; T)",
      ],
      err: [],
    });
  });

  it("golden: none due", () => {
    const r = runInFixtureParent({ FACTS_TODAY: "2030-01-14" });
    expect(r).toEqual({ code: 0, out: ["facts:due: none due on 2030-01-14"], err: [] });
  });

  it("golden: only the tax file due", () => {
    const r = runInFixtureParent({ FACTS_TODAY: "2030-01-15" });
    expect(r).toEqual({
      code: 0,
      out: ["facts due on 2030-01-15:", "- data/tax/2031.json (next_check 2030-01-15)"],
      err: [],
    });
  });

  it("without FACTS_TODAY, today is the current UTC date from now()", () => {
    // 2030-02-28T23:30-01:00 is 2030-03-01T00:30Z: the UTC date is 2030-03-01.
    const r = runInFixtureParent({}, new Date("2030-02-28T23:30:00-01:00"));
    expect(r.code).toBe(0);
    expect(r.out[0]).toBe("facts due on 2030-03-01:");
    expect(r.out).toHaveLength(4);
  });

  it("FACTS_TODAY takes precedence over now()", () => {
    const r = runInFixtureParent({ FACTS_TODAY: "2030-01-14" }, new Date("2030-12-31T12:00:00Z"));
    expect(r.out).toEqual(["facts:due: none due on 2030-01-14"]);
  });

  it("the repository's own data/ runs with exit 0", () => {
    const r = run(repoPath("data"), { FACTS_TODAY: "2000-01-01" });
    expect(r).toEqual({ code: 0, out: ["facts:due: none due on 2000-01-01"], err: [] });
  });
});

describe("AC18: runFactsDue returns 1 with the issues on err when data is invalid", () => {
  it("malformed facts.json → 1, and every issue line from loadData is on err", () => {
    const dir = tempDir();
    writeFile(dir, "facts.json", "{ not json");
    writeFile(dir, "tax/2030.json", taxDoc(2030));
    const load = loadData(dir);
    if (load.ok) throw new Error("test bug: expected invalid data");
    const expected = formatFactsIssues(load.error).replace(/\n$/, "").split("\n");

    const r = run(dir, { FACTS_TODAY: "2030-03-01" });
    expect(r.code).toBe(1);
    for (const line of expected) expect(r.err).toContain(line);
  });

  it("a schema problem in a fact → 1, with the fact's path on err", () => {
    const dir = tempDir();
    const doc = factsDoc();
    setAt(doc, "facts[2].unit", "furlongs");
    writeFile(dir, "facts.json", doc);
    const r = run(dir, { FACTS_TODAY: "2030-03-01" });
    expect(r.code).toBe(1);
    expect(r.err.join("\n")).toContain("facts[2].unit");
  });

  it("invalid data prints no due list on out", () => {
    const dir = tempDir();
    writeFile(dir, "facts.json", "{ not json");
    const r = run(dir, { FACTS_TODAY: "2030-03-01" });
    expect(r.code).toBe(1);
    expect(
      r.out.filter((l) => l.startsWith("facts due on") || l.startsWith("facts:due: none due")),
    ).toEqual([]);
  });
});

describe("AC18: runFactsDue returns 2 for an invalid FACTS_TODAY", () => {
  for (const today of ["2030-02-30", "2030-3-1", "tomorrow", "20300301", "2030-03-01T00:00:00Z"]) {
    it(`FACTS_TODAY=${JSON.stringify(today)} → 2`, () => {
      const r = run(fixtureDataDir(), { FACTS_TODAY: today });
      expect(r.code).toBe(2);
      expect(
        r.out.filter((l) => l.startsWith("facts due on") || l.startsWith("facts:due: none due")),
      ).toEqual([]);
    });
  }
});
