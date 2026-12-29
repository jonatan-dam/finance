// T159 tables command: tablesErrorLine (src/tables-command/SPEC.md § Tables command, "Internal"; § Messages; criterion
// WT9). The texts are written out as in the table of the SPEC. The errors in a whole command are in run.errors.test.ts.
import { beforeAll, describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { expectNoLeak } from "../../tests/helpers/tables.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { outputModule } from "../../tests/helpers/tables-command.js";
import type { PinnedTablesSource, TablesError } from "../store/index.js";

/** The internal function, with the signature of the SPEC. */
type Module = { readonly tablesErrorLine: (error: TablesError, year: number) => string };
let tablesErrorLine: Module["tablesErrorLine"];
beforeAll(async () => {
  ({ tablesErrorLine } = await outputModule<Module>());
});

/** The year of the errors; the year of the line is the argument, 2030. */
const year = 2031;
const path = "/srv/example-app/tables/withholding-tables-2031.zip";
const line = (rest: string): string => `no withholding tables for 2030: ${rest}`;

type Of<K extends TablesError["kind"]> = Extract<TablesError, { readonly kind: K }>;
/** Written as records, so that the type checker wants every word that `TablesError` knows. */
const FIELDS: Readonly<Record<keyof PinnedTablesSource, true>> = {
  year: true,
  url: true,
  zipSha256: true,
  zipBytes: true,
  entryName: true,
  entrySha256: true,
  entryBytes: true,
};
const ZIP_REASONS: Readonly<Record<Of<"bad-zip">["reason"], true>> = {
  "no-end-record": true,
  "entry-count": true,
  "entry-name": true,
  method: true,
  encrypted: true,
  zip64: true,
  inflate: true,
};
const REDIRECT_REASONS: Readonly<Record<Of<"redirect-refused">["reason"], true>> = {
  "no-location": true,
  scheme: true,
  host: true,
  "too-many": true,
};
const PARTS = ["zip", "entry"] as const;
const keys = <K extends string>(record: Readonly<Record<K, true>>): K[] =>
  Object.keys(record) as K[];

/** Every kind but the ones with more words has one entry here. */
const PLAIN: Readonly<
  Record<
    Exclude<
      TablesError["kind"],
      "invalid-source" | "size-mismatch" | "checksum-mismatch" | "bad-zip" | "redirect-refused"
    >,
    readonly [TablesError, string]
  >
> = {
  "invalid-dir": [
    { kind: "invalid-dir" },
    "invalid-dir, store.tables_dir is not a valid directory path",
  ],
  missing: [{ kind: "missing", year, path }, "missing, there is no stored file"],
  unreadable: [{ kind: "unreadable", year, path }, "unreadable, the stored file cannot be read"],
  "http-status": [
    { kind: "http-status", year, status: 503 },
    "http-status, the server answered with status 503",
  ],
  network: [
    { kind: "network", year },
    "network, the server cannot be reached, or the connection was lost",
  ],
  timeout: [{ kind: "timeout", year }, "timeout, the download took longer than 120 seconds"],
  "write-failed": [
    { kind: "write-failed", year, path },
    "write-failed, the file could not be written to store.tables_dir",
  ],
};

describe("WT9 tablesErrorLine", () => {
  it.each(Object.entries(PLAIN))("%s", (_, [error, text]) => {
    expect(tablesErrorLine(error, 2030)).toBe(line(text));
  });

  it.each(keys(FIELDS))("invalid-source, the field %s", (field) => {
    expect(tablesErrorLine({ kind: "invalid-source", field }, 2030)).toBe(
      line(`invalid-source, the pinned value ${field} is not valid`),
    );
  });

  it.each(PARTS)("size-mismatch, the part %s", (part) => {
    expect(
      tablesErrorLine({ kind: "size-mismatch", year, part, expected: 1200, actual: 1199 }, 2030),
    ).toBe(
      line(
        `size-mismatch, the ${part} does not have the pinned size: 1200 bytes expected, 1199 found`,
      ),
    );
  });

  it.each(PARTS)("checksum-mismatch, the part %s, without either checksum", (part) => {
    const [expected, actual] = ["a".repeat(64), "b".repeat(64)];
    expect(tablesErrorLine({ kind: "checksum-mismatch", year, part, expected, actual }, 2030)).toBe(
      line(`checksum-mismatch, the ${part} does not have the pinned checksum`),
    );
  });

  it.each(keys(ZIP_REASONS))("bad-zip, the reason %s", (reason) => {
    expect(tablesErrorLine({ kind: "bad-zip", year, reason }, 2030)).toBe(
      line(`bad-zip, the zip cannot be used: ${reason}`),
    );
  });

  it.each(keys(REDIRECT_REASONS))("redirect-refused, the reason %s", (reason) => {
    expect(tablesErrorLine({ kind: "redirect-refused", year, reason }, 2030)).toBe(
      line(`redirect-refused, the server sent a redirect that is not followed: ${reason}`),
    );
  });

  it.each([
    [0, "0"],
    [2 ** 53 - 1, "9007199254740991"],
    [2 ** 53, "more"],
    [Infinity, "more"],
  ])("a size of %d is shown as %s", (actual, text) => {
    const error = { kind: "size-mismatch", year, part: "zip", expected: 1200, actual } as const;
    expectNoLeak(error);
    expect(tablesErrorLine(error, 2030)).toBe(
      line(
        `size-mismatch, the zip does not have the pinned size: 1200 bytes expected, ${text} found`,
      ),
    );
  });
});
