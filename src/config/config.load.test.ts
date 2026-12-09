// T002 config: loading from disk, the config path from the environment, and issue formatting
// (src/config/SPEC.md § Instance config › Acceptance criteria 1, 2, 3, 19).
import { chmodSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { issuesOf, VALID_CONFIG_FILE, valueOf } from "../../tests/helpers/config.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { RUNS_AS_ROOT, repoPath, tempDir, writeFile } from "../../tests/helpers/json.js";
import type { ConfigLoadError } from "./index.js";
import { CONFIG_PATH_ENV, configPathFromEnv, formatConfigIssues, loadConfig } from "./index.js";

const validText = () => readFileSync(repoPath(VALID_CONFIG_FILE), "utf8");

describe("AC1: config/example.json loads with loadConfig and returns ok: true", () => {
  it("accepts the repository's synthetic example config", () => {
    const config = valueOf(loadConfig(repoPath("config/example.json")));
    expect(config.version).toBe(1);
  });

  it("the example uses the T002 schema: tax_card_gap_ore, loans[].kind + amortisation, no sync.times_per_day", () => {
    const config = valueOf(loadConfig(repoPath("config/example.json")));
    expect(Number.isSafeInteger(config.alerts.tax_card_gap_ore)).toBe(true);
    for (const loan of config.loans) {
      expect(["student", "mortgage", "other"]).toContain(loan.kind);
      expect(["annuity", "serial"]).toContain(loan.amortisation);
    }
    expect(Object.keys(config.sync)).not.toContain("times_per_day");
  });

  it("accepts the synthetic test fixture fixtures/config/valid.json", () => {
    expect(loadConfig(repoPath(VALID_CONFIG_FILE)).ok).toBe(true);
  });
});

describe("AC2: loadConfig file-level failures", () => {
  it('a missing file returns exactly one not-found issue for that file, with path ""', () => {
    const path = `${tempDir()}/does-not-exist.json`;
    const issues = issuesOf(loadConfig(path));
    expect(issues).toHaveLength(1);
    expect(issues[0]).toMatchObject({ kind: "not-found", file: path, path: "" });
  });

  it("a directory returns an unreadable issue", () => {
    const dir = tempDir();
    const issues = issuesOf(loadConfig(dir));
    expect(issues).toHaveLength(1);
    expect(issues[0]).toMatchObject({ kind: "unreadable", file: dir, path: "" });
  });

  it.skipIf(RUNS_AS_ROOT)("a file without read permission returns an unreadable issue", () => {
    const path = writeFile(tempDir(), "instance.json", validText());
    chmodSync(path, 0o000);
    const issues = issuesOf(loadConfig(path));
    expect(issues).toHaveLength(1);
    expect(issues[0]).toMatchObject({ kind: "unreadable", file: path, path: "" });
  });

  it("malformed JSON returns an invalid-json issue", () => {
    const path = writeFile(tempDir(), "instance.json", '{"version": 1, "banks": [');
    const issues = issuesOf(loadConfig(path));
    expect(issues).toHaveLength(1);
    expect(issues[0]).toMatchObject({ kind: "invalid-json", file: path, path: "" });
  });

  it("an empty file returns an invalid-json issue", () => {
    const path = writeFile(tempDir(), "instance.json", "");
    expect(issuesOf(loadConfig(path))[0]).toMatchObject({ kind: "invalid-json", path: "" });
  });

  it("a valid config with a // comment returns invalid-json (plain JSON only)", () => {
    const path = writeFile(tempDir(), "instance.json", `// synthetic comment\n${validText()}`);
    expect(issuesOf(loadConfig(path))[0]).toMatchObject({ kind: "invalid-json", path: "" });
  });

  it("a valid config with a /* block comment */ returns invalid-json", () => {
    const text = validText().replace('"version": 1,', '"version": 1, /* synthetic */');
    const path = writeFile(tempDir(), "instance.json", text);
    expect(issuesOf(loadConfig(path))[0]).toMatchObject({ kind: "invalid-json", path: "" });
  });

  it("a valid config with a trailing comma returns invalid-json", () => {
    const text = validText().replace(/\}\s*$/, ",}");
    const path = writeFile(tempDir(), "instance.json", text);
    expect(issuesOf(loadConfig(path))[0]).toMatchObject({ kind: "invalid-json", path: "" });
  });

  it("the same text without the comment or trailing comma is accepted (the cases above fail only on syntax)", () => {
    const path = writeFile(tempDir(), "instance.json", validText());
    expect(loadConfig(path).ok).toBe(true);
  });
});

describe("AC3: configPathFromEnv", () => {
  it("CONFIG_PATH_ENV is FINANCE_CONFIG", () => {
    expect(CONFIG_PATH_ENV).toBe("FINANCE_CONFIG");
  });

  it("returns the value of FINANCE_CONFIG unchanged", () => {
    expect(configPathFromEnv({ FINANCE_CONFIG: "/srv/app/instance.json" })).toEqual({
      ok: true,
      value: "/srv/app/instance.json",
    });
  });

  it("unset FINANCE_CONFIG returns one not-configured issue", () => {
    const issues = issuesOf(configPathFromEnv({ OTHER_VARIABLE: "/srv/app/instance.json" }));
    expect(issues).toHaveLength(1);
    expect(issues[0]?.kind).toBe("not-configured");
  });

  it("an explicitly undefined FINANCE_CONFIG returns a not-configured issue", () => {
    expect(issuesOf(configPathFromEnv({ FINANCE_CONFIG: undefined }))[0]?.kind).toBe(
      "not-configured",
    );
  });

  it("empty FINANCE_CONFIG returns a not-configured issue", () => {
    expect(issuesOf(configPathFromEnv({ FINANCE_CONFIG: "" }))[0]?.kind).toBe("not-configured");
  });

  it("never falls back to the example path or any default", () => {
    for (const env of [{}, { FINANCE_CONFIG: "" }]) {
      const result = configPathFromEnv(env);
      expect(result.ok).toBe(false);
      expect(JSON.stringify(result)).not.toContain("example.json");
    }
  });
});

describe("AC19: formatConfigIssues prints one line per issue as <file>: <path>: <message>", () => {
  const error: ConfigLoadError = {
    issues: [
      {
        kind: "invalid-schema",
        file: "/srv/app/instance.json",
        path: "version",
        message: "must be 1",
      },
      {
        kind: "invalid-reference",
        file: "/srv/app/instance.json",
        path: "accounts[0].bank",
        message: "names no bank id",
      },
      { kind: "not-found", file: "/srv/app/other.json", path: "", message: "file not found" },
    ],
  };

  it("one line per issue, path omitted when it is empty", () => {
    const lines = formatConfigIssues(error).replace(/\n$/, "").split("\n");
    expect(lines).toEqual([
      "/srv/app/instance.json: version: must be 1",
      "/srv/app/instance.json: accounts[0].bank: names no bank id",
      "/srv/app/other.json: file not found",
    ]);
  });

  it("a single issue gives a single line", () => {
    const one: ConfigLoadError = { issues: [error.issues[0] as ConfigLoadError["issues"][number]] };
    expect(formatConfigIssues(one).replace(/\n$/, "")).toBe(
      "/srv/app/instance.json: version: must be 1",
    );
  });
});
