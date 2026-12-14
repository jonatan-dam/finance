// T023 core: Adapter output types (SPEC.md § Public API › Adapter output types; acceptance criteria
// C1–C6; invariants for Adapter output types; synthetic example "Adapter output types (T023)").
//
// C1–C3 and the example are type-level: they are checked by `pnpm typecheck`, which compiles test files
// (tsconfig `include` has `src/**/*.ts`). Each check is a `const` whose type is `true` only when the
// assertion holds, or a `// @ts-expect-error` line that must stay an error. C4–C6 are static checks of
// the non-test source under `src/`, run by vitest. C7 (no behaviour change) is the rest of the suite:
// every approved test in src/core, src/config, src/ingest and src/adapters/enable-banking, unedited.
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join, posix } from "node:path";
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { importSpecifiers, stripComments } from "../../tests/helpers/boundaries.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { repoPath } from "../../tests/helpers/json.js";
import * as core from "./index.js";
// C1: a type-only import of all four from src/core/index.ts compiles.
import type { AccountBalance, FetchBatch, FetchedTransaction, IsoDate, Money } from "./index.js";
import { ore } from "./index.js";
// C3: the re-exports, through each module's public index.
import type { IsoDate as ConfigIsoDate } from "../config/index.js";
import type {
  FetchBatch as IngestFetchBatch,
  FetchedTransaction as IngestFetchedTransaction,
} from "../ingest/index.js";
// eslint-disable-next-line no-restricted-imports -- C3 compares the re-exported types with core's
import type {
  AccountBalance as EbAccountBalance,
  FetchBatch as EbFetchBatch,
  FetchedTransaction as EbFetchedTransaction,
} from "../adapters/enable-banking/index.js";

/** True only when A and B are identical types (keys, `readonly`, optionality and member types). */
/* eslint-disable @typescript-eslint/no-unnecessary-type-parameters -- the identity-check idiom needs T */
type Equal<A, B> =
  (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2 ? true : false;
/* eslint-enable @typescript-eslint/no-unnecessary-type-parameters */

// ---- C2: literal copies of the SPEC shapes (src/core/SPEC.md § Adapter output types) ----

type SpecFetchedTransaction = {
  readonly accountId: string;
  readonly status: "pending" | "booked";
  readonly amount: Money;
  readonly bookingDate: string | null;
  readonly transactionDate: string;
  readonly description: string;
  readonly fields: Readonly<Record<string, string | null>>;
  readonly rawRef: string;
};

type SpecFetchBatch = {
  readonly accountId: string;
  readonly window: { readonly from: string; readonly to: string };
  readonly pendingComplete: boolean;
  readonly transactions: readonly SpecFetchedTransaction[];
};

type SpecAccountBalance = {
  readonly accountId: string;
  readonly amount: Money;
  readonly balanceType: string;
  readonly referenceDate: string | null;
  readonly rawRef: string;
};

// ---- Synthetic example (SPEC.md § Synthetic examples › Adapter output types (T023)) ----

const _synthetic = true;
const tx: FetchedTransaction = {
  accountId: "acc-001",
  status: "booked",
  amount: ore(-12550),
  bookingDate: "2026-03-02",
  transactionDate: "2026-03-02",
  description: "COFFEE SHOP 1",
  fields: { entry_reference: "ref-synth-1", amount: "-12550", merchant_category_code: null },
  rawRef: "raw-synth-1",
};
const pending: FetchedTransaction = {
  ...tx,
  status: "pending",
  bookingDate: null,
  rawRef: "raw-synth-2",
};
const batch: FetchBatch = {
  accountId: "acc-001",
  window: { from: "2026-03-01", to: "2026-03-31" },
  pendingComplete: true,
  transactions: [tx, pending],
};
const balance: AccountBalance = {
  accountId: "acc-001",
  amount: ore(120000),
  balanceType: "ITAV",
  referenceDate: null,
  rawRef: "raw-synth-3",
};
const date: IsoDate = "2026-03-01";

describe("C1: src/core/index.ts exports IsoDate, FetchedTransaction, FetchBatch and AccountBalance", () => {
  it("a type-only import of all four from src/core/index.ts compiles (checked by tsc)", () => {
    type Exported = [IsoDate, FetchedTransaction, FetchBatch, AccountBalance];
    const count: Exported["length"] = 4;
    expect(count).toBe(4);
  });
});

describe("C2: each core type equals its SPEC shape", () => {
  it("the Equal helper tells readonly, nullability and member types apart (self-test)", () => {
    const readonlyDiffers: Equal<{ readonly a: string }, { a: string }> = false;
    const nullDiffers: Equal<{ readonly a: string | null }, { readonly a: string }> = false;
    const optionalDiffers: Equal<{ readonly a?: string }, { readonly a: string | undefined }> =
      false;
    const brandDiffers: Equal<{ readonly a: Money }, { readonly a: number }> = false;
    const same: Equal<{ readonly a: string }, { readonly a: string }> = true;
    expect([readonlyDiffers, nullDiffers, optionalDiffers, brandDiffers, same]).toEqual([
      false,
      false,
      false,
      false,
      true,
    ]);
  });

  it("IsoDate equals string (checked by tsc)", () => {
    const isoDate: Equal<IsoDate, string> = true;
    expect(isoDate).toBe(true);
  });

  it("FetchedTransaction equals the SPEC shape (checked by tsc)", () => {
    const fetched: Equal<FetchedTransaction, SpecFetchedTransaction> = true;
    expect(fetched).toBe(true);
  });

  it("FetchBatch equals the SPEC shape, with transactions of the core FetchedTransaction (checked by tsc)", () => {
    const fetchBatch: Equal<FetchBatch, SpecFetchBatch> = true;
    const items: Equal<FetchBatch["transactions"][number], FetchedTransaction> = true;
    const window: Equal<FetchBatch["window"], { readonly from: IsoDate; readonly to: IsoDate }> =
      true;
    expect([fetchBatch, items, window]).toEqual([true, true, true]);
  });

  it("AccountBalance equals the SPEC shape (checked by tsc)", () => {
    const accountBalance: Equal<AccountBalance, SpecAccountBalance> = true;
    expect(accountBalance).toBe(true);
  });

  it("the synthetic example values compile as the core types", () => {
    expect(_synthetic).toBe(true);
    expect(batch.transactions).toEqual([tx, pending]);
    expect(balance.amount).toBe(120000);
    expect(date).toBe("2026-03-01");
  });

  it("the SPEC's compile errors stay errors: plain number amount, missing rawRef, unknown status, null transactionDate", () => {
    // @ts-expect-error -- a plain number is not Money
    const plainAmount: FetchedTransaction = { ...tx, amount: -12550 };
    // @ts-expect-error -- rawRef is required
    const noRawRef: FetchedTransaction = {
      accountId: "acc-001",
      status: "booked",
      amount: ore(-12550),
      bookingDate: "2026-03-02",
      transactionDate: "2026-03-02",
      description: "COFFEE SHOP 1",
      fields: {},
    };
    // @ts-expect-error -- status is "pending" or "booked"
    const vanished: FetchedTransaction = { ...tx, status: "vanished" };
    // @ts-expect-error -- transactionDate is never null
    const noDate: FetchedTransaction = { ...tx, transactionDate: null };
    expect([plainAmount, noRawRef, vanished, noDate]).toHaveLength(4);
  });
});

describe("C3: the re-exports from config, ingest and enable-banking are the core types", () => {
  it("IsoDate from src/config/index.ts equals core's (checked by tsc)", () => {
    const config: Equal<ConfigIsoDate, IsoDate> = true;
    expect(config).toBe(true);
  });

  it("FetchedTransaction and FetchBatch from src/ingest/index.ts equal core's (checked by tsc)", () => {
    const fetched: Equal<IngestFetchedTransaction, FetchedTransaction> = true;
    const fetchBatch: Equal<IngestFetchBatch, FetchBatch> = true;
    expect([fetched, fetchBatch]).toEqual([true, true]);
  });

  it("FetchedTransaction, FetchBatch and AccountBalance from src/adapters/enable-banking/index.ts equal core's (checked by tsc)", () => {
    const fetched: Equal<EbFetchedTransaction, FetchedTransaction> = true;
    const fetchBatch: Equal<EbFetchBatch, FetchBatch> = true;
    const accountBalance: Equal<EbAccountBalance, AccountBalance> = true;
    expect([fetched, fetchBatch, accountBalance]).toEqual([true, true, true]);
  });

  it("the example values are assignable to each re-exported type and back (invariant)", () => {
    const configDate: ConfigIsoDate = date;
    const coreDate: IsoDate = configDate;
    const ingestTx: IngestFetchedTransaction = tx;
    const ingestBatch: IngestFetchBatch = batch;
    const ebTx: EbFetchedTransaction = ingestTx;
    const ebBatch: EbFetchBatch = ingestBatch;
    const ebBalance: EbAccountBalance = balance;
    const backTx: FetchedTransaction = ebTx;
    const backBatch: FetchBatch = ebBatch;
    const backBalance: AccountBalance = ebBalance;
    expect([coreDate, backTx, backBatch, backBalance]).toEqual([date, tx, batch, balance]);
  });
});

// ---- Static source checks (C4–C6) ----

const NAMES = ["IsoDate", "FetchedTransaction", "FetchBatch", "AccountBalance"] as const;

/** Every non-test TypeScript file under src/, as a repo-relative POSIX path with its text. */
function srcSources(): { file: string; text: string }[] {
  const dir = repoPath("src");
  return readdirSync(dir, { recursive: true, encoding: "utf8" })
    .map((f) => f.split("\\").join("/"))
    .filter((f) => f.endsWith(".ts") && !f.endsWith(".test.ts"))
    .sort()
    .map((f) => ({ file: `src/${f}`, text: readFileSync(join(dir, f), "utf8") }));
}

/** Files (repo-relative) that declare `name` as a type alias or interface, comments stripped. */
function declaringFiles(name: string): string[] {
  const decl = new RegExp(`\\b(?:type\\s+${name}\\s*(?:<[^=]*>)?\\s*=|interface\\s+${name}\\b)`);
  return srcSources()
    .filter(({ text }) => decl.test(stripComments(text)))
    .map(({ file }) => file);
}

/** The module a repo-relative source path belongs to: "src/adapters/<name>" or "src/<name>". */
function moduleOf(file: string): string {
  const parts = file.split("/");
  return parts[1] === "adapters" ? parts.slice(0, 3).join("/") : parts.slice(0, 2).join("/");
}

/** One imported or re-exported name: the name at the source, the specifier and its resolved path. */
type NameImport = { file: string; name: string; from: string; target: string };

/** Names brought in by `import {…} from` and `export {…} from`, `type` forms included. */
function namedImports(file: string, text: string): NameImport[] {
  const code = stripComments(text);
  const statement = /\b(?:import|export)\s+(?:type\s+)?\{([^}]*)\}\s*from\s*["']([^"']+)["']/g;
  const found: NameImport[] = [];
  for (const m of code.matchAll(statement)) {
    const from = m[2] ?? "";
    const target = from.startsWith(".") ? posix.normalize(posix.join(dirname(file), from)) : from;
    for (const part of (m[1] ?? "").split(",")) {
      const name = part
        .trim()
        .replace(/^type\s+/, "")
        .split(/\s+as\s+/)[0]
        ?.trim();
      if (name) found.push({ file, name, from, target });
    }
  }
  return found;
}

const CORE_INDEX = /^src\/core\/index(\.js|\.ts)?$/;
const USERS = ["src/config", "src/ingest", "src/adapters/enable-banking"];

describe("C4: one definition; each type is declared exactly once, in src/core", () => {
  it.each(NAMES)(
    "%s is declared exactly once in non-test source, in a file under src/core/",
    (name) => {
      const files = declaringFiles(name);
      expect(files, `files declaring ${name}`).toHaveLength(1);
      expect(files[0] ?? "").toMatch(/^src\/core\//);
    },
  );

  it("the declaration check finds a declaration with or without export, and ignores comments (self-test)", () => {
    const decl = /\b(?:type\s+IsoDate\s*(?:<[^=]*>)?\s*=|interface\s+IsoDate\b)/;
    expect(decl.test(stripComments("export type IsoDate = string;"))).toBe(true);
    expect(decl.test(stripComments("type IsoDate = string;"))).toBe(true);
    expect(decl.test(stripComments("// type IsoDate = string;\n/* type IsoDate = string */"))).toBe(
      false,
    );
    expect(decl.test(stripComments('import type { IsoDate } from "../core/index.js";'))).toBe(
      false,
    );
  });
});

describe("C5: config, ingest and enable-banking get the four types only through src/core/index.ts", () => {
  for (const user of USERS) {
    it(`${user} imports or re-exports these names only from src/core/index.ts or its own files`, () => {
      const offenders = srcSources()
        .filter(({ file }) => moduleOf(file) === user)
        .flatMap(({ file, text }) => namedImports(file, text))
        .filter(({ name }) => (NAMES as readonly string[]).includes(name))
        .filter(({ target }) => !CORE_INDEX.test(target) && moduleOf(target) !== user)
        .map(({ file, name, from }) => `${file}: ${name} from ${from}`);
      expect(offenders).toEqual([]);
    });
  }

  it("the import check resolves specifiers and reads type and renamed imports (self-test)", () => {
    const text = [
      'import type { IsoDate } from "../config/index.js";',
      'import { type FetchBatch as B, other } from "../../core/index.js";',
      'export type { AccountBalance } from "./types.js";',
    ].join("\n");
    expect(namedImports("src/adapters/enable-banking/types.ts", text)).toEqual([
      {
        file: "src/adapters/enable-banking/types.ts",
        name: "IsoDate",
        from: "../config/index.js",
        target: "src/adapters/config/index.js",
      },
      {
        file: "src/adapters/enable-banking/types.ts",
        name: "FetchBatch",
        from: "../../core/index.js",
        target: "src/core/index.js",
      },
      {
        file: "src/adapters/enable-banking/types.ts",
        name: "other",
        from: "../../core/index.js",
        target: "src/core/index.js",
      },
      {
        file: "src/adapters/enable-banking/types.ts",
        name: "AccountBalance",
        from: "./types.js",
        target: "src/adapters/enable-banking/types.js",
      },
    ]);
    expect(moduleOf("src/adapters/config/index.js")).toBe("src/adapters/config");
    expect(moduleOf("src/ingest/types.ts")).toBe("src/ingest");
  });
});

/** Runtime exports of src/core/index.ts before T023 (T001 Money and T013 rate helpers). */
const RUNTIME_EXPORTS_BEFORE_T023 = [
  "ZERO",
  "abs",
  "add",
  "addPercent",
  "addRates",
  "allocate",
  "allocateByWeights",
  "applyCredit",
  "compare",
  "compareRates",
  "equals",
  "fromDebitCredit",
  "greaterThan",
  "isMoney",
  "isNegative",
  "isPositive",
  "isZero",
  "kroner",
  "lessThan",
  "max",
  "maxRate",
  "min",
  "minRate",
  "multiply",
  "multiplyDivide",
  "negate",
  "ore",
  "parseMoney",
  "parsePercent",
  "parseRate",
  "percentOf",
  "rateEquals",
  "rateSign",
  "rateToDecimalString",
  "rateToPercentString",
  "removePercent",
  "reverse",
  "roundTo",
  "runningBalance",
  "sign",
  "subtract",
  "subtractRates",
  "sum",
  "toDebitCredit",
  "toDecimalString",
  "toOre",
  "withinTolerance",
];

describe("C6: the runtime exports of src/core/index.ts are unchanged and core imports no other module", () => {
  it("Object.keys of src/core/index.ts equals the list before T023", () => {
    expect(Object.keys(core).sort()).toEqual([...RUNTIME_EXPORTS_BEFORE_T023].sort());
  });

  it("every import in non-test src/core source is a file of src/core itself", () => {
    const outside = srcSources()
      .filter(({ file }) => moduleOf(file) === "src/core")
      .flatMap(({ file, text }) => importSpecifiers(text).map((spec) => ({ file, spec })))
      .filter(({ spec }) => !/^\.\/[^/]+$/.test(spec))
      .map(({ file, spec }) => `${file}: ${spec}`);
    expect(outside).toEqual([]);
  });

  it("src/core/index.ts exports the four names only in `export type` statements", () => {
    const code = stripComments(readFileSync(repoPath("src/core/index.ts"), "utf8"));
    const exportsOfName = (name: string) =>
      [...code.matchAll(/\bexport\s+(type\s+)?\{([^}]*)\}/g)].filter((m) =>
        (m[2] ?? "")
          .split(",")
          .map((p) =>
            p
              .trim()
              .split(/\s+as\s+/)[0]
              ?.trim(),
          )
          .includes(name),
      );
    for (const name of NAMES) {
      const statements = exportsOfName(name);
      expect(statements.length, `export statements naming ${name}`).toBeGreaterThan(0);
      expect(
        statements.every((m) => m[1] !== undefined),
        `${name} is exported only with export type`,
      ).toBe(true);
    }
  });
});
