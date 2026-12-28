// T117 config: where backups of the store go and which secret holds the backup key
// (src/config/SPEC.md § Acceptance criteria › Backup options, BK2–BK9; BK1 is about the approved tests,
// BK10 is in config.backup-types.test.ts and BK11 in config.backup.properties.test.ts).
//
// Every case starts from fixtures/config/valid.json, which has no `backup` and no `store.tables_dir`, and
// whose `store.key_ref` is `secret:store-key`. Every value is synthetic.
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { issuesOf, validConfig, valueOf } from "../../tests/helpers/config.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  getAt,
  type Json,
  type JsonObject,
  readJson,
  repoPath,
  setAt,
} from "../../tests/helpers/json.js";
import type { ConfigResult, InstanceConfig } from "./index.js";
import { formatConfigIssues, loadConfig, parseConfig } from "./index.js";

const FILE = "/synthetic/instance.json";
const DIR = "backup.dir";
const KEY_REF = "backup.key_ref";
const STORE_KEY_REF = "store.key_ref";

/** `B` of the criteria. */
const B = { dir: "/var/lib/example-app/backups", key_ref: "secret:backup-key" };

/** Parses the fixture with `backup` set to `backup`, after the other `edits` (path → value). */
function parseWith(backup: Json, edits: JsonObject = {}): ConfigResult<InstanceConfig> {
  const c = validConfig();
  for (const [path, value] of Object.entries(edits)) setAt(c, path, value);
  setAt(c, "backup", backup);
  return parseConfig(c, FILE);
}

/** Exactly one `invalid-schema` issue at each of `paths`, and no other issue. */
function expectIssuesAt(result: ConfigResult<InstanceConfig>, paths: readonly string[]): void {
  const found = issuesOf(result).map(({ kind, path }) => `${kind} at ${path}`);
  expect(found.sort()).toEqual(paths.map((path) => `invalid-schema at ${path}`).sort());
}

/** "Rejected at" of the criteria: exactly one issue, `invalid-schema`, at `path`. */
const expectRejectedAt = (result: ConfigResult<InstanceConfig>, path: string) => {
  expectIssuesAt(result, [path]);
};

describe("BK2: config/example.json carries the section and loads with it", () => {
  it("the example has backup equal to B", () => {
    const raw = readJson("config/example.json") as JsonObject;
    expect(raw._synthetic).toBe(true);
    expect(raw.backup).toStrictEqual(B);
  });

  it("the example loads with ok: true, and the returned backup deep-equals B", () => {
    expect(valueOf(loadConfig(repoPath("config/example.json"))).backup).toStrictEqual(B);
  });
});

describe("BK3: the section is optional and changes only its own key", () => {
  it("the fixture has no backup key and loads; the returned config has no backup key", () => {
    const input = validConfig();
    expect("backup" in input).toBe(false);
    expect("tables_dir" in (input.store as JsonObject)).toBe(false);
    expect(getAt(input, STORE_KEY_REF)).toBe("secret:store-key");
    expect("backup" in valueOf(parseConfig(input, FILE))).toBe(false);
  });

  it("with B added, the returned backup deep-equals B and every other key is the same as without it", () => {
    const without = valueOf(parseConfig(validConfig(), FILE));
    const config = valueOf(parseWith(B));
    expect(config.backup).toStrictEqual(B);
    expect(config).toStrictEqual({ ...without, backup: B });
  });
});

describe("BK4: backup.dir is an absolute path with no .. segment", () => {
  for (const dir of [
    "/var/lib/example-app/backups",
    "/",
    "/srv/backups/",
    "/srv/..backups",
    "/srv/backups..",
    "/srv/a.b/backups",
  ]) {
    it(`accepts ${JSON.stringify(dir)} and returns it unchanged`, () => {
      expect(valueOf(parseWith({ ...B, dir })).backup).toStrictEqual({ ...B, dir });
    });
  }

  for (const dir of [
    "backups",
    "./backups",
    "~/backups",
    "..",
    "../backups",
    "/..",
    "/srv/../backups",
    "/srv/backups/..",
    "",
    1,
    null,
    true,
    ["/srv/backups"],
    { path: "/srv/backups" },
  ] satisfies Json[]) {
    it(`rejects ${JSON.stringify(dir)} at ${DIR}`, () => {
      expectRejectedAt(parseWith({ ...B, dir }), DIR);
    });
  }
});

describe("BK5: backup.key_ref is a secret reference", () => {
  for (const key_ref of ["secret:backup-key", "secret:b", "secret:2-backup"]) {
    it(`accepts ${JSON.stringify(key_ref)} and returns it unchanged`, () => {
      expect(valueOf(parseWith({ ...B, key_ref })).backup).toStrictEqual({ ...B, key_ref });
    });
  }

  for (const key_ref of [
    "backup-key",
    "secret:",
    "secret:Backup-Key",
    "secret:backup_key",
    "secret:-backup",
    " secret:backup-key",
    "/run/example-app/backup-key",
    "0".repeat(64), // the form of a key
    "",
    1,
    null,
    true,
    ["secret:backup-key"],
    {},
  ] satisfies Json[]) {
    it(`rejects ${JSON.stringify(key_ref)} at ${KEY_REF}`, () => {
      expectRejectedAt(parseWith({ ...B, key_ref }), KEY_REF);
    });
  }
});

describe("BK6: backup as a whole", () => {
  for (const value of [null, [], "x", 3, true] satisfies Json[]) {
    it(`${JSON.stringify(value)} is rejected at backup`, () => {
      expectRejectedAt(parseWith(value), "backup");
    });
  }

  it(`B without dir is rejected at ${DIR}`, () => {
    expectRejectedAt(parseWith({ key_ref: B.key_ref }), DIR);
  });

  it(`B without key_ref is rejected at ${KEY_REF}`, () => {
    expectRejectedAt(parseWith({ dir: B.dir }), KEY_REF);
  });

  it(`{} gives exactly two issues, at ${DIR} and ${KEY_REF}`, () => {
    expectIssuesAt(parseWith({}), [DIR, KEY_REF]);
  });

  it("B with an extra key note is rejected at backup.note", () => {
    expectRejectedAt(parseWith({ ...B, note: "synthetic" }), "backup.note");
  });

  it(`B with dir renamed to directory gives exactly two issues, at backup.directory and ${DIR}`, () => {
    expectIssuesAt(parseWith({ directory: B.dir, key_ref: B.key_ref }), ["backup.directory", DIR]);
  });
});

describe("BK7: the backup key and the store key are two secrets", () => {
  const sameKey = { ...B, key_ref: "secret:store-key" };

  it(`secret:store-key, which store.key_ref names, is rejected at ${KEY_REF}`, () => {
    expectRejectedAt(parseWith(sameKey), KEY_REF);
  });

  it("secret:store-key loads when store.key_ref is secret:store-key-2", () => {
    const config = valueOf(parseWith(sameKey, { [STORE_KEY_REF]: "secret:store-key-2" }));
    expect(config.backup).toStrictEqual(sameKey);
    expect(config.store.key_ref).toBe("secret:store-key-2");
  });

  it(`with dir "backups" too there are exactly two issues, at ${DIR} and ${KEY_REF}`, () => {
    expectIssuesAt(parseWith({ ...sameKey, dir: "backups" }), [DIR, KEY_REF]);
  });

  it(`store-key without secret: in both gives exactly two issues, at ${STORE_KEY_REF} and ${KEY_REF}`, () => {
    const result = parseWith({ ...B, key_ref: "store-key" }, { [STORE_KEY_REF]: "store-key" });
    expectIssuesAt(result, [STORE_KEY_REF, KEY_REF]);
  });
});

describe("BK8: no other rule; the config loads and backup is returned unchanged", () => {
  it("dir equal to actual.work_dir", () => {
    const backup = { ...B, dir: "/run/example-app/actual" };
    const config = valueOf(parseWith(backup));
    expect(config.actual.work_dir).toBe(backup.dir);
    expect(config.backup).toStrictEqual(backup);
  });

  const tablesDir = "/var/lib/example-app/tables";
  for (const [relation, dir] of [
    ["equal to", tablesDir],
    ["inside", `${tablesDir}/backups`],
    ["above", "/var/lib/example-app"],
  ] as const) {
    it(`dir ${dir}, ${relation} store.tables_dir`, () => {
      const backup = { ...B, dir };
      const config = valueOf(parseWith(backup, { "store.tables_dir": tablesDir }));
      expect(config.store.tables_dir).toBe(tablesDir);
      expect(config.backup).toStrictEqual(backup);
    });
  }

  for (const [field, key_ref] of [
    ["store.path_ref", "secret:store-path"],
    ["actual.api_key_ref", "secret:actual-key"],
    ["banks[0].credentials_ref", "secret:bank-a"],
  ] as const) {
    it(`key_ref ${key_ref}, which ${field} names`, () => {
      expect(getAt(validConfig(), field)).toBe(key_ref);
      const backup = { ...B, key_ref };
      expect(valueOf(parseWith(backup)).backup).toStrictEqual(backup);
    });
  }
});

describe("BK9: all problems are reported together, and no message contains a value", () => {
  const MARK = "zz-distinct";
  const same = "secret:zz-distinct-same-zz";
  const parseBadValues = () =>
    parseWith({ dir: "zz-distinct-dir-zz", key_ref: "zz-distinct-key-zz" }, { version: 2 });
  const parseSameKey = () => parseWith({ ...B, key_ref: same }, { [STORE_KEY_REF]: same });

  it(`version 2 with two bad values gives exactly three issues, at version, ${DIR} and ${KEY_REF}`, () => {
    expectIssuesAt(parseBadValues(), ["version", DIR, KEY_REF]);
  });

  it(`one distinct secret in both references is rejected at ${KEY_REF}`, () => {
    expectRejectedAt(parseSameKey(), KEY_REF);
  });

  for (const [name, parse, paths] of [
    ["the two bad values", parseBadValues, [DIR, KEY_REF]],
    ["the secret in both references", parseSameKey, [KEY_REF]],
  ] as const) {
    it(`no issue message and no formatConfigIssues line shows ${name}`, () => {
      const issues = issuesOf(parse());
      // The values must have reached their own rules; otherwise this test would show nothing.
      expect(issues.map(({ path }) => path)).toEqual(expect.arrayContaining([...paths]));
      const texts = [
        ...issues.map(({ message }) => message),
        ...formatConfigIssues({ issues }).split("\n"),
      ];
      for (const text of texts) expect(text).not.toContain(MARK);
    });
  }
});
