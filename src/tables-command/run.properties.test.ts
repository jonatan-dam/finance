// T159 tables command: the property tests of src/tables-command/SPEC.md § Invariants (criterion WT12). Generated arguments,
// environments, configs, years, facts, answers and stored files, on real files. Deterministic: fast-check with a fixed
// seed. `command` checks after every run that the code is 0, 1 or 2, that the lines fit the code, that the file is valid
// with code 0 and that nothing has changed otherwise, that every request goes to the pinned host, at most four of them, and
// that no line holds a marker. The tests here compare the result with the first cause in the order of the SPEC, and count
// what they saw, so that none is empty.
import { mkdirSync, rmdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { removeTempDirs, writeWithMode } from "../../tests/helpers/files.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { PIN_NAMES, pinId, type Pins, withoutPin } from "../../tests/helpers/pinned-tables.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { flipped, MARKERS, ok200, redirect, statusReply } from "../../tests/helpers/tables.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  ADDRESS_MARKER,
  alreadyPresent,
  command,
  configLines,
  configure,
  downloaded,
  type Edit,
  expectRefused,
  IN_REPOSITORY,
  installCommandGuards,
  invalidConfig,
  NO_ARGUMENTS,
  NO_DIRECTORY,
  NO_FACTS,
  noPins,
  noTables,
  type Over,
  prepare,
  putFile,
  type Reply,
  TEXT_MARKER,
  withoutPrefix,
  withoutTablesDir,
  withPercentCard,
  withTablesDir,
  withYear,
  world,
  type World,
  writePins,
  zipPath,
} from "../../tests/helpers/tables-command.js";
import { runTablesCommand } from "./index.js";

installCommandGuards();

const SEED = 159_159;
/** Each run writes real files. */
const SLOW_MS = 120_000;

const often = <T>(usual: T, ...others: readonly T[]): fc.Arbitrary<T> =>
  fc.oneof(
    { weight: 14, arbitrary: fc.constant(usual) },
    { weight: 1, arbitrary: fc.constantFrom(...others) },
  );

// ---- Whole commands ----

/** The answer of the server, or of the whole chain of requests. */
const answerArb = fc.oneof(
  { weight: 3, arbitrary: fc.constant({ kind: "zip" as const }) },
  fc.record({
    kind: fc.constant("changed" as const),
    at: fc.nat({ max: 10_000 }),
    mask: fc.integer({ min: 1, max: 255 }),
  }),
  fc.record({
    kind: fc.constant("size" as const),
    /** Bytes that are missing or too many. */
    by: fc.oneof(fc.integer({ min: -20, max: -1 }), fc.integer({ min: 1, max: 20 })),
  }),
  fc.record({
    kind: fc.constant("status" as const),
    status: fc.constantFrom(201, 204, 300, 304, 400, 404, 500, 599),
  }),
  { weight: 2, arbitrary: fc.record({ kind: fc.constant("same-host" as const), hops: fc.nat(5) }) },
  fc.record({
    kind: fc.constant("elsewhere" as const),
    hops: fc.nat(3),
    to: fc.constantFrom("host", "port", "scheme", "no-location"),
  }),
  fc.constantFrom({ kind: "rejects" as const }, { kind: "throws" as const }),
);
type AnswerPlan = typeof answerArb extends fc.Arbitrary<infer T> ? T : never;

const planArb = fc.record({
  args: often<readonly string[]>([], [""], [TEXT_MARKER], ["--dir", TEXT_MARKER]),
  config: often("ok", "unset", "no-file", "invalid"),
  percentCard: fc.boolean(),
  dir: often("ok", "absent", "in-repository", "backslashes", "missing", "a-file"),
  facts: often("ok", "missing", "invalid"),
  /** The ends are those of `tax.income_year`. */
  year: fc.oneof(fc.integer({ min: 2000, max: 2100 }), fc.constantFrom(2000, 2100)),
  pins: often("ok", "other-year", "left-out", "unknown", "spaces", "http", "upper-case"),
  pin: fc.constantFrom(...PIN_NAMES),
  port: fc.constantFrom("", ":8443"),
  text: fc.string({ unit: "binary", minLength: 1, maxLength: 60 }),
  stored: fc.constantFrom("nothing", "nothing", "valid", "changed", "text", "a-directory"),
  answer: answerArb,
  deaf: fc.boolean(),
});
type Plan = typeof planArb extends fc.Arbitrary<infer T> ? T : never;

function repliesOf(answer: AnswerPlan, zip: Buffer): readonly Reply[] {
  const hop = redirect(307, `/${MARKERS.location}.zip`);
  switch (answer.kind) {
    case "zip":
      return [ok200(zip)];
    case "changed":
      return [ok200(flipped(zip, answer.at % zip.length, answer.mask))];
    case "size":
      return [
        ok200(
          answer.by < 0
            ? zip.subarray(0, answer.by)
            : Buffer.concat([zip, Buffer.from(MARKERS.body).subarray(0, answer.by)]),
        ),
      ];
    case "status":
      return [statusReply(answer.status)];
    case "same-host":
      return [...Array.from({ length: answer.hops }, () => hop), ok200(zip)];
    case "elsewhere": {
      const to = {
        host: `https://other.example/${MARKERS.location}.zip`,
        port: `https://tables.example:9443/${MARKERS.location}.zip`,
        scheme: `http://tables.example/${MARKERS.location}.zip`,
        "no-location": undefined,
      }[answer.to];
      return [...Array.from({ length: answer.hops }, () => hop), redirect(302, to), ok200(zip)];
    }
    case "rejects":
      return [() => Promise.reject(new Error(MARKERS.library))];
    case "throws":
      return [
        () => {
          throw new Error(MARKERS.library);
        },
      ];
  }
}

/** The error of the answer, or null when the zip arrives, and how many requests that takes. */
function answerOf(answer: AnswerPlan, zip: Buffer): readonly [string | null, number] {
  const refused = (reason: string): string =>
    `redirect-refused, the server sent a redirect that is not followed: ${reason}`;
  switch (answer.kind) {
    case "zip":
      return [null, 1];
    case "changed":
      return ["checksum-mismatch, the zip does not have the pinned checksum", 1];
    case "size":
      return [
        `size-mismatch, the zip does not have the pinned size: ${String(zip.length)} bytes expected, ${String(zip.length + answer.by)} found`,
        1,
      ];
    case "status":
      return [`http-status, the server answered with status ${String(answer.status)}`, 1];
    case "same-host":
      return answer.hops > 3 ? [refused("too-many"), 4] : [null, answer.hops + 1];
    case "elsewhere":
      return [refused(answer.to === "port" ? "host" : answer.to), answer.hops + 1];
    case "rejects":
    case "throws":
      return ["network, the server cannot be reached, or the connection was lost", 1];
  }
}

const isStored = (plan: Plan): boolean => plan.dir === "ok" || plan.dir === "in-repository";

/** Sets up the machine of the plan, and gives what the command is started with. */
function build(plan: Plan): { w: World; over: Over } {
  const w = world({
    text: plan.text,
    url: `https://tables.example${plan.port}/${String(plan.year)}/${ADDRESS_MARKER}.zip`,
  });
  const edits: Edit[] = [withYear(plan.year)];
  if (plan.percentCard) edits.push(withPercentCard);
  if (plan.dir === "absent") edits.push(withoutTablesDir);
  if (plan.dir === "in-repository") edits.push(withTablesDir(join(w.repoDir, "tables")));
  if (plan.dir === "backslashes") edits.push(withTablesDir(`${w.base}/x\\..\\y`));
  if (plan.config === "invalid") edits.push(invalidConfig);
  configure(w, ...edits);
  if (plan.config === "no-file") rmSync(w.configPath);

  const changed: Readonly<Record<string, Pins>> = {
    "left-out": withoutPin(w.pins, plan.pin),
    unknown: { ...w.pins, [plan.pin]: null },
    spaces: { ...w.pins, zip_bytes: "1 000" },
    http: { ...w.pins, url: `http://tables.example/${ADDRESS_MARKER}.zip` },
    "upper-case": { ...w.pins, zip_sha256: "A".repeat(64) },
  };
  writePins(w, changed[plan.pins] ?? w.pins, plan.year + (plan.pins === "other-year" ? 1 : 0));
  if (plan.facts === "missing") rmSync(w.factsPath);
  if (plan.facts === "invalid") writeWithMode(w.factsPath, `{"_synthetic":true}${TEXT_MARKER}`);

  if (plan.dir === "missing" || plan.dir === "a-file") rmdirSync(w.tablesDir);
  if (plan.dir === "a-file") writeWithMode(w.tablesDir, "synthetic");
  if (isStored(plan)) {
    if (plan.stored === "valid") putFile(w, w.zip, plan.year);
    if (plan.stored === "changed") putFile(w, flipped(w.zip, 0), plan.year);
    if (plan.stored === "text") putFile(w, Buffer.from(MARKERS.body), plan.year);
    if (plan.stored === "a-directory") mkdirSync(zipPath(w.tablesDir, plan.year), { mode: 0o700 });
  }
  const env = plan.config === "unset" ? {} : { FINANCE_CONFIG: w.configPath };
  return {
    w,
    over: { args: plan.args, env, deaf: plan.deaf, replies: repliesOf(plan.answer, w.zip) },
  };
}

type Expected = {
  readonly code: 0 | 1 | 2;
  /** The lines of `out` with code 0, else those of `err`. */
  readonly lines: readonly string[];
  readonly requests: number;
};

/** The result of the first cause in the order of SPEC § Order of a command. */
function expected(plan: Plan, w: World, env: NonNullable<Over["env"]>): Expected {
  const refused = (...lines: readonly string[]): Expected => ({ code: 1, lines, requests: 0 });
  const failed = (rest: string, requests: number): Expected => ({
    code: 2,
    lines: [noTables(rest, plan.year)],
    requests,
  });
  const pin = (name: typeof plan.pin): Expected =>
    refused(noPins(pinId(plan.year, name), plan.year));

  if (plan.args.length > 0) return refused(NO_ARGUMENTS);
  if (plan.config !== "ok") return refused(...configLines(env));
  if (plan.dir === "absent") return refused(NO_DIRECTORY);
  if (plan.dir === "in-repository") return refused(IN_REPOSITORY);
  if (plan.facts !== "ok") return refused(NO_FACTS);
  if (plan.pins === "other-year") return pin("url");
  if (plan.pins === "left-out" || plan.pins === "unknown") return pin(plan.pin);
  if (plan.pins === "spaces") return pin("zip_bytes");
  // From here on it is the order of `fetchWithholdingTables` (src/store/SPEC.md § Withholding tables).
  if (plan.dir === "backslashes")
    return failed("invalid-dir, store.tables_dir is not a valid directory path", 0);
  if (plan.pins === "http") return failed("invalid-source, the pinned value url is not valid", 0);
  if (plan.pins === "upper-case")
    return failed("invalid-source, the pinned value zipSha256 is not valid", 0);
  if (plan.dir === "ok" && plan.stored === "valid")
    return { code: 0, lines: [alreadyPresent(w.zip.length, plan.year)], requests: 0 };
  const [error, requests] = answerOf(plan.answer, w.zip);
  if (error !== null) return failed(error, requests);
  if (plan.dir === "a-file" || (plan.dir === "ok" && plan.stored === "a-directory"))
    return failed("write-failed, the file could not be written to store.tables_dir", requests);
  return { code: 0, lines: [downloaded(w.zip.length, plan.year)], requests };
}

describe("WT12 invariants", () => {
  it(
    "every command resolves with 0, 1 or 2 and has the lines of its code; the file is valid with 0, and nothing changes with 1 or 2",
    async () => {
      const codes = { 0: 0, 1: 0, 2: 0 };
      const kinds = new Set<string>();
      await fc.assert(
        fc.asyncProperty(planArb, async (plan) => {
          const { w, over } = build(plan);
          const want = expected(plan, w, over.env ?? {});
          const ran = await command(w, over);
          expect({
            code: ran.code,
            lines: ran.code === 0 ? ran.out : ran.err,
            requests: ran.requests.length,
          }).toEqual(want);
          codes[want.code] += 1;
          if (want.code === 2) kinds.add(/: ([a-z-]+), /.exec(want.lines[0] ?? "")?.[1] ?? "");
          if (want.code === 0) kinds.add(want.requests === 0 ? "present" : "downloaded");
          removeTempDirs();
        }),
        { seed: SEED, numRuns: 300 },
      );
      for (const code of [0, 1, 2] as const) expect(codes[code]).toBeGreaterThan(20);
      expect([...kinds].sort()).toEqual([
        "checksum-mismatch",
        "downloaded",
        "http-status",
        "invalid-dir",
        "invalid-source",
        "network",
        "present",
        "redirect-refused",
        "size-mismatch",
        "write-failed",
      ]);
    },
    SLOW_MS,
  );

  it(
    "with at least one argument the result is the refusal for arguments, whatever the rest is",
    async () => {
      const argArb = fc.oneof(
        fc.string({ unit: "binary", maxLength: 20 }),
        fc.constantFrom("", "-", "--", "--help", "0", " ", "2030"),
      );
      await fc.assert(
        fc.asyncProperty(
          planArb,
          fc.array(argArb, { minLength: 1, maxLength: 4 }),
          async (plan, args) => {
            const { w, over } = build(plan);
            await expectRefused(w, [NO_ARGUMENTS], { ...over, args });
            removeTempDirs();
          },
        ),
        { seed: SEED, numRuns: 60 },
      );
    },
    SLOW_MS,
  );

  it(
    "store.tables_dir is in the repository exactly when its segments begin with those of repoDir",
    async () => {
      /** Any segment but `..`, an empty one and `.`; often a part of another one, or with a backslash. */
      const segmentArb = fc.oneof(
        fc.constantFrom("srv", "app", "App", "app-2", "app\\x", "...", "..x", "x..", " ", "a b"),
        fc
          .string({ unit: "binary", minLength: 1, maxLength: 6 })
          .filter((s) => !s.includes("/") && s !== "." && s !== ".."),
      );
      const segmentsArb = fc.array(segmentArb, { maxLength: 4 });
      /** The path of the segments, with empty segments and `.` between them and at the end. */
      const pathArb = (segments: readonly string[]): fc.Arbitrary<string> =>
        fc
          .array(fc.array(fc.constantFrom("", "."), { maxLength: 2 }), {
            minLength: segments.length + 1,
            maxLength: segments.length + 1,
          })
          .map((extra) => {
            const all = extra.flatMap((dots, i) => [...dots, ...segments.slice(i, i + 1)]);
            return `/${all.join("/")}`;
          });
      const casesArb = segmentsArb
        .chain((repo) =>
          fc.record({
            repo: fc.constant(repo),
            dir: fc.oneof(
              segmentsArb,
              segmentsArb.map((rest) => [...repo, ...rest]),
              fc.nat({ max: repo.length }).map((n) => repo.slice(0, n)),
              // The last segment of the repository goes on: a directory beside it.
              segmentArb.map((more) => [...repo.slice(0, -1), `${repo.at(-1) ?? "x"}${more}`]),
            ),
          }),
        )
        .chain(({ repo, dir }) =>
          fc.record({
            inside: fc.constant(repo.every((segment, i) => dir[i] === segment)),
            repoDir: pathArb(repo),
            tablesDir: pathArb(dir),
          }),
        );

      const w = world();
      const seen = { inside: 0, outside: 0 };
      await fc.assert(
        fc.asyncProperty(casesArb, async ({ inside, repoDir, tablesDir }) => {
          configure(w, withTablesDir(tablesDir));
          // Without a facts file, a path that passes this step is refused by the next one.
          const { io, out, err } = prepare(w, {
            repoDir,
            factsPath: join(w.base, "no-facts.json"),
          });
          expect(await runTablesCommand(io)).toBe(1);
          expect(out).toEqual([]);
          expect(withoutPrefix(err)).toEqual([inside ? IN_REPOSITORY : NO_FACTS]);
          seen[inside ? "inside" : "outside"] += 1;
        }),
        { seed: SEED, numRuns: 300 },
      );
      expect(seen.inside).toBeGreaterThan(50);
      expect(seen.outside).toBeGreaterThan(50);
    },
    SLOW_MS,
  );
});
