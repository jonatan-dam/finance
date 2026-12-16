// T032 config: the optional `planner_web.access_link_file` (src/config/SPEC.md § Acceptance criteria ›
// Access link file (T032), criteria LF1–LF3). Every case starts from fixtures/config/valid.json, which
// has no such field. The type of the field is checked in config.planner-types.test.ts (PL14).
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { expectIssueAt, issuesOf, validConfig, valueOf } from "../../tests/helpers/config.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { type Json, type JsonObject, readJson, repoPath, setAt } from "../../tests/helpers/json.js";
import { loadConfig, parseConfig } from "./index.js";

const FILE = "synthetic-config.json";
const FIELD = "planner_web.access_link_file";
/** The SPEC's synthetic value. */
const EXAMPLE = "/run/example-app/access-link";

const parseWith = (value: Json) => parseConfig(setAt(validConfig(), FIELD, value), FILE);

/** The field is known: a good value loads. Each rejection test checks this, so that it cannot pass as "unknown key". */
const expectFieldIsKnown = (): void => {
  expect(valueOf(parseWith(EXAMPLE)).planner_web?.access_link_file).toBe(EXAMPLE);
};

describe("LF1 access_link_file is an optional absolute path, returned unchanged", () => {
  for (const path of [EXAMPLE, "/access-link", "/run/..example/link", "/run/a.b/link.."]) {
    it(`"${path}" loads and is returned unchanged`, () => {
      expect(valueOf(parseWith(path)).planner_web?.access_link_file).toBe(path);
    });
  }

  it("without the field the config loads, and the returned planner_web has no access_link_file key", () => {
    expectFieldIsKnown();
    const web = valueOf(parseConfig(validConfig(), FILE)).planner_web;
    expect(web).toBeDefined();
    expect(Object.keys(web ?? {})).not.toContain("access_link_file");
  });
});

describe("LF2 any other value gives invalid-schema at planner_web.access_link_file", () => {
  const bad: [string, Json][] = [
    ['"access-link"', "access-link"],
    ['"./access-link"', "./access-link"],
    ['"/run/../access-link"', "/run/../access-link"],
    ['a trailing .. segment "/run/.."', "/run/.."],
    ['""', ""],
    ["42", 42],
    ["null", null],
  ];
  for (const [what, value] of bad) {
    it(`${what} is rejected`, () => {
      expectFieldIsKnown();
      expectIssueAt(parseWith(value), "invalid-schema", FIELD);
    });
  }

  it('with "zz-distinct-link-zz" no issue message contains the value', () => {
    expectFieldIsKnown();
    const result = parseWith("zz-distinct-link-zz");
    expectIssueAt(result, "invalid-schema", FIELD);
    for (const { message } of issuesOf(result)) expect(message).not.toContain("zz-distinct-link");
  });
});

describe("LF3 config/example.json carries planner_web.access_link_file", () => {
  it("has a synthetic absolute path there, and loads with ok: true and that value", () => {
    const example = readJson("config/example.json") as { planner_web: JsonObject };
    const path = example.planner_web.access_link_file;
    expect(typeof path, "type of access_link_file in config/example.json").toBe("string");
    expect(path).toMatch(/^\//);
    const loaded = valueOf(loadConfig(repoPath("config/example.json")));
    expect(loaded.planner_web?.access_link_file).toBe(path);
  });
});
