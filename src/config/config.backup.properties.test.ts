// T117 config, criterion BK11: property-test invariants for the backup options
// (src/config/SPEC.md § Invariants › Property-test invariants (T117)). The generators cover `backup` absent,
// valid and invalid, paths with and without a `..` segment, and equal and different secret names.
// Every value is synthetic.
import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { issuesOf, validConfig, valueOf } from "../../tests/helpers/config.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { type Json, setAt } from "../../tests/helpers/json.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import "../../tests/helpers/money.js"; // fixed fast-check seed and run count (fc.configureGlobal)
import type { ConfigResult, InstanceConfig } from "./index.js";
import { parseConfig } from "./index.js";

const FILE = "/synthetic/instance.json";
const SECTION = "backup";
const DIR = "backup.dir";
const KEY_REF = "backup.key_ref";

// ---- Reference rules (SPEC § Validation rules (T117)) ----

const isDir = (x: unknown): x is string =>
  typeof x === "string" && x.startsWith("/") && !x.split("/").includes("..");
const isRef = (x: unknown): x is string =>
  typeof x === "string" && /^secret:[a-z0-9][a-z0-9-]*$/.test(x);

/** Paths of the issues that the rules give for one value of `backup`; undefined is an absent section. */
function sectionIssues(section: Json | undefined, storeKeyRef: string): string[] {
  if (section === undefined) return [];
  if (section === null || typeof section !== "object" || Array.isArray(section)) return [SECTION];
  const { dir, key_ref } = section;
  const unknown = Object.keys(section).filter((key) => key !== "dir" && key !== "key_ref");
  return [
    ...(isDir(dir) ? [] : [DIR]),
    ...(isRef(key_ref) && key_ref !== storeKeyRef ? [] : [KEY_REF]),
    ...unknown.map((key) => `${SECTION}.${key}`),
  ];
}

// ---- Generators ----

type Section = { readonly dir: string; readonly key_ref: string };

/** The generated parts of a config. All but `section` are always valid by their own rules. */
type Parts<S extends Json | undefined = Json | undefined> = {
  /** `backup`; undefined is an absent section. */
  readonly section: S;
  readonly storeKeyRef: string;
  readonly storePathRef: string;
  /** `store.tables_dir`; undefined is an absent field. */
  readonly tablesDir: string | undefined;
  /** `actual.work_dir`. */
  readonly workDir: string;
};

/** Names of secrets, from one character up. */
const nameArb = fc.oneof(
  fc.constantFrom("a", "0", "a-", "store-key", "backup-key"),
  fc.stringMatching(/^[a-z0-9][a-z0-9-]{0,30}$/),
);
const refTo = (name: string) => `secret:${name}`;
const refArb = nameArb.map(refTo);

/** Two different secret names; a name that only adds characters to the other is common. */
const differentNamesArb = fc
  .oneof(
    fc.tuple(nameArb, nameArb),
    nameArb.map((name): [string, string] => [name, `${name}-2`]),
    nameArb.map((name): [string, string] => [`${name}-2`, name]),
  )
  .filter(([m, n]) => m !== n);

/** Path segments that every path field accepts; some have dots, but none is `..`. */
const segmentArb = fc.oneof(
  fc.constantFrom("srv", "backups", "a.b", "..backups", "backups..", "...", "."),
  fc.stringMatching(/^[a-z0-9_-]{1,12}$/),
);
const pathOf = (segments: readonly string[]) => `/${segments.join("/")}`;
/** Valid for `backup.dir`, `store.tables_dir` and `actual.work_dir`; `/` is one of them. */
const plainDirArb = fc.array(segmentArb, { maxLength: 4 }).map(pathOf);
/** Any path that the rule of `backup.dir` accepts: any character, empty segments, a slash at the end. */
const dirArb = fc.oneof(
  plainDirArb,
  plainDirArb.map((dir) => `${dir}/`),
  fc
    .array(fc.oneof(segmentArb, fc.string({ unit: "binary" })), { maxLength: 4 })
    .map(pathOf)
    .filter(isDir),
);

/** An absolute path with one `..` segment: at the start, in the middle or at the end. */
const dotDotDirArb = fc
  .tuple(fc.array(segmentArb, { maxLength: 3 }), fc.array(segmentArb, { maxLength: 3 }))
  .map(([before, after]) => pathOf([...before, "..", ...after]));
const jsonArb = fc.jsonValue().map((value) => value as Json);
/** Any JSON value that breaks the rule of `backup.dir`; values close to a valid one are common. */
const invalidDirArb: fc.Arbitrary<Json> = fc
  .oneof(
    dotDotDirArb,
    plainDirArb.map((dir) => dir.slice(1)),
    plainDirArb.map((dir) => ` ${dir}`),
    fc.constantFrom<Json[]>("", ".", "..", "~", null, true, 0, [], {}),
    dirArb.map((dir) => [dir]),
    dirArb.map((dir) => ({ dir })),
    jsonArb,
  )
  .filter((value) => !isDir(value));
/** Any JSON value that is not a `SecretRef`; values close to one are common. */
const invalidRefArb: fc.Arbitrary<Json> = fc
  .oneof(
    nameArb,
    nameArb.map((name) => refTo(`-${name}`)),
    nameArb.map((name) => refTo(`${name}_`)),
    nameArb.map((name) => refTo(`${name}A`)),
    refArb.map((ref) => ` ${ref}`),
    refArb.map((ref) => `${ref}\n`),
    fc.constantFrom<Json[]>("", "secret:", null, false, 0, [], {}),
    refArb.map((ref) => [ref]),
    refArb.map((ref) => ({ ref })),
    jsonArb,
  )
  .filter((value) => !isRef(value));

/** The parts of a config with a valid `backup`, whose directory comes from `dirs`. */
const presentPartsArb = (dirs: fc.Arbitrary<string>): fc.Arbitrary<Parts<Section>> =>
  fc
    .record({
      dir: dirs,
      names: differentNamesArb,
      storePathRef: refArb,
      tablesDir: fc.option(plainDirArb, { nil: undefined }),
      workDir: plainDirArb,
    })
    .map(({ dir, names: [storeName, backupName], ...rest }) => ({
      ...rest,
      section: { dir, key_ref: refTo(backupName) },
      storeKeyRef: refTo(storeName),
    }));

/** The valid section of `parts`, broken in one or two ways. */
function brokenSectionArb({ section, storeKeyRef }: Parts<Section>): fc.Arbitrary<Json> {
  const { dir, key_ref } = section;
  return fc.oneof(
    fc.constantFrom<Json[]>(null, [], "x", 3, true, {}),
    fc.constantFrom<Json[]>({ dir }, { key_ref }, { directory: dir, key_ref }),
    fc.constantFrom<Json[]>({ dir, key_ref, note: "synthetic" }, { dir, key_ref: storeKeyRef }),
    invalidDirArb.map((bad) => ({ dir: bad, key_ref })),
    invalidRefArb.map((bad) => ({ dir, key_ref: bad })),
    fc.record({ dir: invalidDirArb, key_ref: invalidRefArb }).map((bad) => ({ ...bad })),
  );
}

/** The section absent or valid. */
const validPartsArb: fc.Arbitrary<Parts<Section | undefined>> = presentPartsArb(dirArb).chain(
  (parts) =>
    fc.option(fc.constant(parts.section), { nil: undefined }).map((section) => ({
      ...parts,
      section,
    })),
);
/** The section absent, valid or invalid. */
const mixedPartsArb = (dirs: fc.Arbitrary<string>): fc.Arbitrary<Parts> =>
  presentPartsArb(dirs).chain((parts) =>
    fc
      .oneof(
        { weight: 1, arbitrary: fc.constant(undefined) },
        { weight: 3, arbitrary: fc.constant<Json>(parts.section) },
        { weight: 2, arbitrary: brokenSectionArb(parts) },
      )
      .map((section) => ({ ...parts, section })),
  );

// ---- Building and reading configs ----

/** Parses the synthetic fixture with the generated parts. */
function parse(parts: Parts): ConfigResult<InstanceConfig> {
  const c = validConfig();
  setAt(c, "store.key_ref", parts.storeKeyRef);
  setAt(c, "store.path_ref", parts.storePathRef);
  if (parts.tablesDir !== undefined) setAt(c, "store.tables_dir", parts.tablesDir);
  setAt(c, "actual.work_dir", parts.workDir);
  if (parts.section !== undefined) setAt(c, SECTION, structuredClone(parts.section));
  return parseConfig(c, FILE);
}

/** Kind and path of every issue, sorted; empty when the config is ok. */
const foundIssues = (result: ConfigResult<InstanceConfig>): string[] =>
  result.ok
    ? []
    : issuesOf(result)
        .map(({ kind, path }) => `${kind} at ${path}`)
        .sort();
/** Exactly one `invalid-schema` issue at each of `paths`, in the form of foundIssues. */
const issuesAt = (paths: readonly string[]) =>
  paths.map((path) => `invalid-schema at ${path}`).sort();

/** A property must not pass because one kind of case never occurred. */
function expectAllSeen(seen: Readonly<Record<string, number>>): void {
  for (const [kind, count] of Object.entries(seen)) expect(count, kind).toBeGreaterThan(0);
}

function jsonKind(value: Json): "null" | "boolean" | "number" | "string" | "list" | "object" {
  if (value === null) return "null";
  if (Array.isArray(value)) return "list";
  if (typeof value === "boolean") return "boolean";
  if (typeof value === "number") return "number";
  return typeof value === "string" ? "string" : "object";
}

// ---- Invariants ----

describe("BK11 property: in every ok config, backup is absent or valid", () => {
  it("backup has exactly dir and key_ref, each valid, and key_ref is not store.key_ref", () => {
    const seen = { absent: 0, present: 0, rejected: 0 };
    fc.assert(
      fc.property(mixedPartsArb(dirArb), (parts) => {
        const result = parse(parts);
        if (!result.ok) {
          seen.rejected += 1;
          return;
        }
        if (!("backup" in result.value)) {
          seen.absent += 1;
          return;
        }
        seen.present += 1;
        const { backup, store } = result.value;
        expect(Object.keys(backup).sort()).toEqual(["dir", "key_ref"]);
        expect(isDir(backup.dir), backup.dir).toBe(true);
        expect(isRef(backup.key_ref), backup.key_ref).toBe(true);
        expect(backup.key_ref).not.toBe(store.key_ref);
      }),
    );
    expectAllSeen(seen);
  });
});

describe("BK11 property: the section is returned exactly as in the input", () => {
  it("present with the same values, or absent", () => {
    const seen = { absent: 0, root: 0, slashAtTheEnd: 0, dotsInAName: 0, other: 0 };
    fc.assert(
      fc.property(validPartsArb, (parts) => {
        const { section } = parts;
        const config = valueOf(parse(parts));
        if (section === undefined) {
          seen.absent += 1;
          expect("backup" in config).toBe(false);
          return;
        }
        if (section.dir === "/") seen.root += 1;
        else if (section.dir.endsWith("/")) seen.slashAtTheEnd += 1;
        else if (section.dir.includes("..")) seen.dotsInAName += 1;
        else seen.other += 1;
        expect(config.backup).toStrictEqual(section);
      }),
    );
    expectAllSeen(seen);
  });
});

describe("BK11 property: two secret names are accepted exactly when they differ", () => {
  it("ok when m and n differ, else exactly one issue, at backup.key_ref", () => {
    const seen = { equal: 0, oneStartsWithTheOther: 0, otherwiseDifferent: 0 };
    const namesArb = fc.oneof(
      nameArb.map((name): [string, string] => [name, name]),
      differentNamesArb,
    );
    fc.assert(
      fc.property(presentPartsArb(dirArb), namesArb, (parts, [m, n]) => {
        if (m === n) seen.equal += 1;
        else if (m.startsWith(n) || n.startsWith(m)) seen.oneStartsWithTheOther += 1;
        else seen.otherwiseDifferent += 1;
        const section = { ...parts.section, key_ref: refTo(n) };
        const result = parse({ ...parts, storeKeyRef: refTo(m), section });
        expect(foundIssues(result)).toEqual(issuesAt(m === n ? [KEY_REF] : []));
      }),
    );
    expectAllSeen(seen);
  });
});

describe("BK11 property: a value that breaks the rule of its field is rejected at that field", () => {
  it("any JSON value that is not a SecretRef as key_ref: exactly one issue, at backup.key_ref", () => {
    const seen = { null: 0, boolean: 0, number: 0, string: 0, list: 0, object: 0 };
    fc.assert(
      fc.property(presentPartsArb(dirArb), invalidRefArb, (parts, key_ref) => {
        seen[jsonKind(key_ref)] += 1;
        const section = { ...parts.section, key_ref };
        expect(foundIssues(parse({ ...parts, section }))).toEqual(issuesAt([KEY_REF]));
      }),
    );
    expectAllSeen(seen);
  });

  it("any JSON value that breaks the rule of dir: exactly one issue, at backup.dir", () => {
    const seen = {
      null: 0,
      boolean: 0,
      number: 0,
      list: 0,
      object: 0,
      notAbsolute: 0,
      dotDotAtTheEnd: 0,
      dotDotBeforeTheEnd: 0,
    };
    const kindOf = (dir: Json): keyof typeof seen => {
      if (typeof dir === "string") {
        if (!dir.startsWith("/")) return "notAbsolute";
        return dir.endsWith("/..") ? "dotDotAtTheEnd" : "dotDotBeforeTheEnd";
      }
      const kind = jsonKind(dir);
      return kind === "string" ? "notAbsolute" : kind;
    };
    fc.assert(
      fc.property(presentPartsArb(dirArb), invalidDirArb, (parts, dir) => {
        seen[kindOf(dir)] += 1;
        const section = { ...parts.section, dir };
        expect(foundIssues(parse({ ...parts, section }))).toEqual(issuesAt([DIR]));
      }),
    );
    expectAllSeen(seen);
  });
});

describe("BK11 property: removing backup from a valid config changes nothing else", () => {
  it("the config stays valid, and the rest of the returned config is the same", () => {
    fc.assert(
      fc.property(presentPartsArb(dirArb), (parts) => {
        const before = valueOf(parse(parts));
        const after = valueOf(parse({ ...parts, section: undefined }));
        expect("backup" in after).toBe(false);
        expect(before).toStrictEqual({ ...after, backup: parts.section });
      }),
    );
  });
});

describe("BK11 property: validity does not depend on how backup relates to the other fields", () => {
  /** Another valid value for `store.path_ref`, `store.tables_dir` or `actual.work_dir`. */
  type Change = Partial<Pick<Parts, "storePathRef" | "tablesDir" | "workDir">>;

  const inside = (dir: string) => `${dir === "/" ? "" : dir}/inside`;
  const above = (dir: string) => dir.slice(0, Math.max(1, dir.lastIndexOf("/")));

  /** Values equal to, inside or above those of the valid section are common; by chance they are rare. */
  const changeArb = ({ dir, key_ref }: Section): fc.Arbitrary<Change> => {
    const nearDirArb = fc.oneof(fc.constantFrom(dir, inside(dir), above(dir)), plainDirArb);
    return fc.oneof(
      fc.oneof(fc.constant(key_ref), refArb).map((storePathRef): Change => ({ storePathRef })),
      fc.option(nearDirArb, { nil: undefined }).map((tablesDir): Change => ({ tablesDir })),
      nearDirArb.map((workDir): Change => ({ workDir })),
    );
  };
  /** A config, whose section is then left out, kept or broken, and one change to another field. */
  const caseArb = presentPartsArb(plainDirArb).chain((valid) =>
    fc.record({
      valid: fc.constant(valid),
      section: fc.oneof(
        { weight: 1, arbitrary: fc.constant(undefined) },
        { weight: 4, arbitrary: fc.constant<Json>(valid.section) },
        { weight: 2, arbitrary: brokenSectionArb(valid) },
      ),
      change: changeArb(valid.section),
    }),
  );

  it("the only issues are those of the section's own rules, before and after changing one valid value", () => {
    const seen = {
      sectionAbsent: 0,
      sectionInvalid: 0,
      pathRefEqual: 0,
      tablesDirEqual: 0,
      tablesDirInside: 0,
      tablesDirAbove: 0,
      tablesDirRemoved: 0,
      workDirEqual: 0,
      workDirInside: 0,
      workDirAbove: 0,
    };
    fc.assert(
      fc.property(caseArb, ({ valid, section, change }) => {
        const parts: Parts = { ...valid, section };
        const paths = sectionIssues(section, parts.storeKeyRef);
        if (section === undefined) seen.sectionAbsent += 1;
        else if (paths.length > 0) seen.sectionInvalid += 1;
        else {
          const { dir, key_ref } = valid.section;
          if (change.storePathRef === key_ref) seen.pathRefEqual += 1;
          if ("tablesDir" in change && change.tablesDir === undefined) seen.tablesDirRemoved += 1;
          for (const field of ["tablesDir", "workDir"] as const) {
            const other = change[field];
            if (other === dir) seen[`${field}Equal`] += 1;
            else if (other === inside(dir)) seen[`${field}Inside`] += 1;
            else if (other === above(dir)) seen[`${field}Above`] += 1;
          }
        }
        expect(foundIssues(parse(parts))).toEqual(issuesAt(paths));
        expect(foundIssues(parse({ ...parts, ...change }))).toEqual(issuesAt(paths));
      }),
    );
    expectAllSeen(seen);
  });
});
