// T009 change to src/config: store.tables_dir (src/config/SPEC.md § Validation rules, § Acceptance
// criteria › Store tables directory (T009); src/store/SPEC.md § Acceptance criteria › Withholding
// tables (T009) › Config).
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { expectIssueAt, validConfig, valueOf } from "../../tests/helpers/config.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { type Json, type JsonObject, readJson, repoPath, setAt } from "../../tests/helpers/json.js";
import { loadConfig, parseConfig } from "./index.js";

const parseWith = (value: Json) => {
  const c = validConfig();
  setAt(c, "store.tables_dir", value);
  return parseConfig(c, "synthetic-config.json");
};

describe("Config: store.tables_dir is optional", () => {
  it("absent → accepted, and the loaded store has no tables_dir", () => {
    const c = validConfig();
    expect((c.store as JsonObject).tables_dir).toBeUndefined();
    const store = valueOf(parseConfig(c, "synthetic-config.json")).store;
    expect(store.tables_dir).toBeUndefined();
  });
});

describe("Config: store.tables_dir, when present, is an absolute path with no .. segment", () => {
  const good = [
    "/var/lib/example-app/tables",
    "/",
    "/srv/tables/",
    "/srv/..tables",
    "/srv/tables..",
    "/srv/a.b/tables",
  ];
  for (const dir of good) {
    it(`"${dir}" → accepted and returned unchanged`, () => {
      expect(valueOf(parseWith(dir)).store.tables_dir).toBe(dir);
    });
  }

  const bad: [string, Json][] = [
    ['a relative path "tables"', "tables"],
    ['a relative path "./tables"', "./tables"],
    ['".."', ".."],
    ['"../tables"', "../tables"],
    ['a .. segment in the middle "/srv/../tables"', "/srv/../tables"],
    ['a trailing .. segment "/srv/tables/.."', "/srv/tables/.."],
    ['"/.."', "/.."],
    ["an empty string", ""],
    ["a Windows path", "C:\\tables"],
    ["a number", 1],
    ["null", null],
    ["a boolean", true],
    ["an array", ["/srv/tables"]],
    ["an object", { path: "/srv/tables" }],
  ];
  for (const [what, value] of bad) {
    it(`${what} → invalid-schema at store.tables_dir`, () => {
      expectIssueAt(parseWith(value), "invalid-schema", "store.tables_dir");
    });
  }
});

describe("Config: config/example.json carries store.tables_dir and still loads", () => {
  it("has store.tables_dir, an absolute path", () => {
    const example = readJson("config/example.json") as { store: JsonObject };
    const dir = example.store.tables_dir;
    expect(typeof dir).toBe("string");
    expect(typeof dir === "string" ? dir : "").toMatch(/^\//);
  });

  it("loads with ok: true and the value from the file", () => {
    const example = readJson("config/example.json") as { store: JsonObject };
    const store = valueOf(loadConfig(repoPath("config/example.json"))).store;
    expect(typeof store.tables_dir).toBe("string");
    expect(store.tables_dir).toBe(example.store.tables_dir);
  });

  it("a config without store.tables_dir also loads (the synthetic valid fixture)", () => {
    expect(parseConfig(validConfig(), "synthetic-config.json").ok).toBe(true);
  });
});
