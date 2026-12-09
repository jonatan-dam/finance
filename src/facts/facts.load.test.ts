// T002 facts: loading files from disk (src/facts/SPEC.md § Acceptance criteria › Facts (T002), AC1, AC2;
// formatFactsIssues from § Loading).
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { factsDoc, fixtureDataDir, issuesOf, taxDoc, valueOf } from "../../tests/helpers/facts.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { repoPath, setAt, tempDir, writeFile } from "../../tests/helpers/json.js";
import type { FactsLoadError } from "./index.js";
import { allFacts, formatFactsIssues, getFact, loadData, loadFacts, loadTaxYear } from "./index.js";

describe('AC1: loadData("data") on the repository\'s own data/ returns ok: true', () => {
  const dataDir = repoPath("data");
  const raw = JSON.parse(readFileSync(join(dataDir, "facts.json"), "utf8")) as {
    facts: { id: string }[];
  };
  const taxFiles = readdirSync(join(dataDir, "tax")).filter((n) => n.endsWith(".json"));

  it("is ok", () => {
    expect(loadData(dataDir).ok).toBe(true);
  });

  it("holds every fact in data/facts.json, in file order", () => {
    const data = valueOf(loadData(dataDir));
    expect(allFacts(data.facts).map((f) => f.id)).toEqual(raw.facts.map((f) => f.id));
  });

  it("holds every tax-year file present in data/tax", () => {
    const data = valueOf(loadData(dataDir));
    const years = taxFiles.map((n) => Number(n.replace(/\.json$/, ""))).sort((a, b) => a - b);
    expect([...data.taxYears.keys()].sort((a, b) => a - b)).toEqual(years);
  });

  it("each data/tax file also loads on its own with loadTaxYear", () => {
    for (const name of taxFiles)
      expect(loadTaxYear(join(dataDir, "tax", name)).ok, name).toBe(true);
  });

  it("data/facts.json also loads on its own with loadFacts", () => {
    expect(loadFacts(join(dataDir, "facts.json")).ok).toBe(true);
  });
});

describe("baseline: the synthetic data directory loads", () => {
  it("loadData(fixtures/facts/data) is ok with both synthetic tax years", () => {
    const data = valueOf(loadData(fixtureDataDir()));
    expect([...data.taxYears.keys()].sort()).toEqual([2030, 2031]);
    expect(getFact(data.facts, "example.wait").value).toBe("30");
  });
});

describe("AC2: not-found, unreadable and invalid-json for each loader", () => {
  const loaders = [
    ["loadFacts", loadFacts, "facts.json"],
    ["loadTaxYear", loadTaxYear, "2030.json"],
  ] as const;

  for (const [name, load, fileName] of loaders) {
    it(`${name}: a missing file → not-found for that file, path ""`, () => {
      const path = join(tempDir(), fileName);
      const issues = issuesOf(load(path));
      expect(issues).toHaveLength(1);
      expect(issues[0]).toMatchObject({ kind: "not-found", file: path, path: "" });
    });

    it(`${name}: a directory → unreadable`, () => {
      const path = join(tempDir(), fileName);
      writeFile(path, "placeholder.txt", "synthetic");
      const issues = issuesOf(load(path));
      expect(issues).toHaveLength(1);
      expect(issues[0]).toMatchObject({ kind: "unreadable", file: path, path: "" });
    });

    it(`${name}: malformed JSON → invalid-json`, () => {
      const path = writeFile(tempDir(), fileName, '{"facts": [');
      const issues = issuesOf(load(path));
      expect(issues).toHaveLength(1);
      expect(issues[0]).toMatchObject({ kind: "invalid-json", file: path, path: "" });
    });

    it(`${name}: JSON with a trailing comma → invalid-json`, () => {
      const valid = name === "loadFacts" ? factsDoc() : taxDoc(2030);
      const path = writeFile(tempDir(), fileName, JSON.stringify(valid).replace(/\}$/, ",}"));
      expect(issuesOf(load(path))[0]).toMatchObject({ kind: "invalid-json", path: "" });
    });
  }

  it("loadData: a data directory without facts.json → not-found for facts.json", () => {
    const dir = tempDir();
    writeFile(dir, "tax/2030.json", taxDoc(2030));
    const issues = issuesOf(loadData(dir));
    expect(issues).toContainEqual(
      expect.objectContaining({ kind: "not-found", file: join(dir, "facts.json"), path: "" }),
    );
  });

  it("loadData: facts.json that is a directory → unreadable", () => {
    const dir = tempDir();
    writeFile(dir, "facts.json/placeholder.txt", "synthetic");
    writeFile(dir, "tax/2030.json", taxDoc(2030));
    const issues = issuesOf(loadData(dir));
    expect(issues).toContainEqual(
      expect.objectContaining({ kind: "unreadable", file: join(dir, "facts.json"), path: "" }),
    );
  });

  it("loadData: malformed facts.json → invalid-json", () => {
    const dir = tempDir();
    writeFile(dir, "facts.json", "{ not json");
    writeFile(dir, "tax/2030.json", taxDoc(2030));
    const issues = issuesOf(loadData(dir));
    expect(issues).toContainEqual(
      expect.objectContaining({ kind: "invalid-json", file: join(dir, "facts.json"), path: "" }),
    );
  });

  it("loadData: a missing data directory → not-found", () => {
    const dir = join(tempDir(), "no-such-dir");
    expect(issuesOf(loadData(dir)).some((i) => i.kind === "not-found")).toBe(true);
  });

  it("loadData reports issues from all broken files at once", () => {
    const dir = tempDir();
    writeFile(dir, "facts.json", "{ not json");
    writeFile(dir, "tax/2030.json", "[ also not json");
    const badYear = taxDoc(2031);
    badYear.personal_allowance = { value: "100000", unit: "NOK", label: "V" };
    writeFile(dir, "tax/2031.json", badYear);

    const issues = issuesOf(loadData(dir));
    expect(issues).toContainEqual(
      expect.objectContaining({ kind: "invalid-json", file: join(dir, "facts.json") }),
    );
    expect(issues).toContainEqual(
      expect.objectContaining({ kind: "invalid-json", file: join(dir, "tax", "2030.json") }),
    );
    expect(
      issues.some(
        (i) =>
          i.kind === "invalid-schema" &&
          i.file === join(dir, "tax", "2031.json") &&
          i.path.startsWith("personal_allowance"),
      ),
      "a schema issue for tax/2031.json personal_allowance",
    ).toBe(true);
  });

  it("loadData reports schema issues in facts.json and in a tax file together", () => {
    const dir = tempDir();
    const doc = factsDoc();
    setAt(doc, "facts[0].unit", "furlongs");
    writeFile(dir, "facts.json", doc);
    const year = taxDoc(2030);
    year.status = "draft";
    writeFile(dir, "tax/2030.json", year);
    const files = new Set(issuesOf(loadData(dir)).map((i) => i.file));
    expect(files).toEqual(new Set([join(dir, "facts.json"), join(dir, "tax", "2030.json")]));
  });
});

describe("formatFactsIssues: one line per issue, <file>: <path>: <message>", () => {
  it("formats each issue on its own line", () => {
    const error: FactsLoadError = {
      issues: [
        {
          kind: "invalid-schema",
          file: "data/facts.json",
          path: "facts[3].applies_to",
          message: "needs applies_from",
        },
        {
          kind: "invalid-schema",
          file: "data/tax/2030.json",
          path: "bracket_tax[1].threshold",
          message: "not increasing",
        },
      ],
    };
    expect(formatFactsIssues(error).replace(/\n$/, "").split("\n")).toEqual([
      "data/facts.json: facts[3].applies_to: needs applies_from",
      "data/tax/2030.json: bracket_tax[1].threshold: not increasing",
    ]);
  });

  it("a file-level issue (empty path) is still one line that starts with the file and ends with the message", () => {
    // SPEC-QUESTION recorded: the facts SPEC does not say whether an empty path is omitted.
    const error: FactsLoadError = {
      issues: [
        { kind: "not-found", file: "data/tax/2030.json", path: "", message: "file not found" },
      ],
    };
    const lines = formatFactsIssues(error).replace(/\n$/, "").split("\n");
    expect(lines).toHaveLength(1);
    expect(lines[0]?.startsWith("data/tax/2030.json: ")).toBe(true);
    expect(lines[0]?.endsWith("file not found")).toBe(true);
  });
});
