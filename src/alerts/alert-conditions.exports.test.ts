// T098, T104, T108, T163 alerts: exports, signatures and imports of the module (src/alerts/SPEC.md § Public API › Alert
// conditions, § Privacy and imports, § Tax-card gap, § Import that fails or stops, § Sending by e-mail; acceptance
// criteria AL1, TA1, IA1 and EM1). Read from the source files, checked by the type checker, or run with another time on
// the clock.
import { readFileSync } from "node:fs";
import type { Duplex } from "node:stream";
import type { ConnectionOptions } from "node:tls";
import ts from "typescript";
import { afterEach, describe, expect, expectTypeOf, it, vi } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { ALERT, at, consent, RULES } from "../../tests/helpers/alerts.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  hasComputedImport,
  importSpecifiers,
  moduleSources,
} from "../../tests/helpers/boundaries.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { repoPath } from "../../tests/helpers/json.js";
import type { IsoDate, Money } from "../core/index.js";
import type { AccountBalanceCheck } from "../reconcile/index.js";
import type { TaxCardGap } from "../tax/index.js";
import type {
  AccountImport,
  Alert,
  AlertConditions,
  AlertMail,
  AlertMessage,
  AlertPlan,
  ConsentEnd,
  ImportProgress,
  MailConnection,
  MailFailure,
  MailIo,
  MailResult,
  MailServer,
} from "./index.js";
import {
  balanceAlerts,
  consentAlerts,
  importAlerts,
  planAlerts,
  sendAlertMail,
  taxCardAlerts,
} from "./index.js";

/** The files of other modules that the module may import: values only from src/core. */
const CORE = "../core/index.js";
const TYPES_ONLY = { reconcile: "../reconcile/index.js", tax: "../tax/index.js" } as const;
/** The files that send by e-mail, and the built-ins that only they may import, with the values they may take. */
const isMailFile = (file: string): boolean => /^src\/alerts\/mail-[a-z0-9-]+\.ts$/.test(file);
const MAIL_BUILTINS = {
  "node:tls": ["checkServerIdentity", "rootCertificates"],
  "node:stream": [],
} as const;
const OWN_FILE = /^\.\/[a-z0-9-]+\.js$/;

const sourceOf = (file: string, text: string) =>
  ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);

/** Every name that `src/alerts/index.ts` exports, types included; "*" for a star export. */
function exportedNames(): string[] {
  const file = "src/alerts/index.ts";
  const names: string[] = [];
  for (const s of sourceOf(file, readFileSync(repoPath(file), "utf8")).statements) {
    if (ts.isExportAssignment(s)) names.push("default");
    if (ts.isExportDeclaration(s)) {
      if (s.exportClause === undefined || !ts.isNamedExports(s.exportClause)) names.push("*");
      else names.push(...s.exportClause.elements.map(({ name }) => name.text));
    }
    if (!ts.canHaveModifiers(s)) continue;
    if (!ts.getModifiers(s)?.some(({ kind }) => kind === ts.SyntaxKind.ExportKeyword)) continue;
    if (ts.isVariableStatement(s))
      names.push(...s.declarationList.declarations.map(({ name }) => name.getText()));
    else names.push((s as ts.DeclarationStatement).name?.getText() ?? "default");
  }
  return names.sort();
}

/** Every node of a source file. */
function nodesOf(file: string, text: string): ts.Node[] {
  const nodes: ts.Node[] = [];
  const visit = (node: ts.Node): void => {
    nodes.push(node);
    ts.forEachChild(node, visit);
  };
  visit(sourceOf(file, text));
  return nodes;
}

/** How often the files of the module import from `specifier`, and every value that they take from it. */
function importsFrom(specifier: string): {
  found: number;
  values: { file: string; name: string }[];
} {
  const values: { file: string; name: string }[] = [];
  let found = 0;
  for (const { file, text } of moduleSources("alerts")) {
    for (const node of nodesOf(file, text)) {
      // A dynamic import gives the values of a module.
      if (ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword)
        values.push({ file, name: "import()" });
      if (!ts.isImportDeclaration(node) && !ts.isExportDeclaration(node)) continue;
      const from = node.moduleSpecifier;
      if (from === undefined || !ts.isStringLiteral(from) || from.text !== specifier) continue;
      found += 1;
      const typeOnly = ts.isImportDeclaration(node)
        ? node.importClause?.phaseModifier === ts.SyntaxKind.TypeKeyword
        : node.isTypeOnly;
      if (typeOnly) continue;
      const named = ts.isImportDeclaration(node)
        ? node.importClause?.namedBindings
        : node.exportClause;
      const hasDefault = ts.isImportDeclaration(node) && node.importClause?.name !== undefined;
      if (
        hasDefault ||
        named === undefined ||
        !(ts.isNamedImports(named) || ts.isNamedExports(named))
      )
        values.push({ file, name: "everything" });
      else
        for (const e of named.elements)
          if (!e.isTypeOnly) values.push({ file, name: (e.propertyName ?? e.name).text });
    }
  }
  return { found, values };
}

describe("AL1, TA1, IA1, EM1 src/alerts/index.ts exports the functions and types of § Public API", () => {
  it("exports exactly the six functions and the thirteen types", () => {
    expect(exportedNames()).toEqual([
      "AccountImport",
      "Alert",
      "AlertConditions",
      "AlertMail",
      "AlertMessage",
      "AlertPlan",
      "ConsentEnd",
      "ImportProgress",
      "MailConnection",
      "MailFailure",
      "MailIo",
      "MailResult",
      "MailServer",
      "balanceAlerts",
      "consentAlerts",
      "importAlerts",
      "planAlerts",
      "sendAlertMail",
      "taxCardAlerts",
    ]);
  });

  it("the functions and types are those of the SPEC (checked by the type checker)", () => {
    expectTypeOf(consentAlerts).toEqualTypeOf<
      (
        consents: readonly (ConsentEnd | null)[],
        rules: { readonly warnDays: readonly number[]; readonly timezone: string },
        now: Date,
      ) => AlertConditions
    >();
    expectTypeOf(balanceAlerts).toEqualTypeOf<
      (checks: readonly AccountBalanceCheck[]) => AlertConditions
    >();
    expectTypeOf(planAlerts).toEqualTypeOf<
      (found: readonly AlertConditions[], sentKeys: readonly string[]) => AlertPlan
    >();
    expectTypeOf(taxCardAlerts).toEqualTypeOf<
      (gap: TaxCardGap, threshold: Money) => AlertConditions
    >();
    expectTypeOf(importAlerts).toEqualTypeOf<
      (
        accounts: readonly AccountImport[],
        rules: { readonly maxAgeDays: number; readonly timezone: string },
        now: Date,
      ) => AlertConditions
    >();
    expectTypeOf<Alert>().toEqualTypeOf<{ readonly key: string; readonly text: string }>();
    expectTypeOf<AlertConditions>().toEqualTypeOf<{
      readonly due: readonly Alert[];
      readonly over: readonly string[];
    }>();
    expectTypeOf<ConsentEnd>().toEqualTypeOf<{ readonly id: string; readonly validUntil: Date }>();
    expectTypeOf<AlertMessage>().toEqualTypeOf<{
      readonly subject: string;
      readonly lines: readonly string[];
    }>();
    expectTypeOf<AlertPlan>().toEqualTypeOf<{
      readonly message: AlertMessage | null;
      readonly keysIfSent: readonly string[];
      readonly keysIfNotSent: readonly string[];
    }>();
    expectTypeOf<ImportProgress>().toEqualTypeOf<
      | { readonly kind: "imported"; readonly to: IsoDate }
      | {
          readonly kind: "never-imported";
          readonly lastTried: IsoDate;
          readonly triedOnOtherDay: boolean;
        }
      | { readonly kind: "never-tried" }
      | { readonly kind: "stored-invalid" }
    >();
    expectTypeOf<AccountImport>().toEqualTypeOf<{
      readonly accountId: string;
      readonly consentEnd: Date | null | "unreadable";
      readonly progress: ImportProgress;
    }>();
  });

  it("EM1 sendAlertMail and its types are those of § Sending by e-mail (checked by the type checker)", () => {
    expectTypeOf(sendAlertMail).toEqualTypeOf<
      (mail: AlertMail, io: MailIo) => Promise<MailResult>
    >();
    expectTypeOf<MailServer>().toEqualTypeOf<{
      readonly host: string;
      readonly port: number;
      readonly user: string;
      readonly from: string;
    }>();
    expectTypeOf<AlertMail>().toEqualTypeOf<{
      readonly message: AlertMessage;
      readonly server: MailServer;
      readonly to: string;
      readonly password: string;
      readonly now: Date;
    }>();
    expectTypeOf<MailConnection>().toEqualTypeOf<Duplex & { readonly authorized: boolean }>();
    expectTypeOf<MailIo>().toEqualTypeOf<{
      readonly connect: (options: ConnectionOptions) => MailConnection;
      readonly randomBytes: (size: number) => Uint8Array;
    }>();
    expectTypeOf<MailFailure>().toEqualTypeOf<
      | "invalid-input"
      | "network"
      | "tls"
      | "timeout"
      | "protocol"
      | "server-refused"
      | "no-login-method"
      | "login-refused"
      | "sender-refused"
      | "recipient-refused"
      | "message-refused"
    >();
    expectTypeOf<MailResult>().toEqualTypeOf<
      { readonly kind: "sent" } | { readonly kind: "failed"; readonly reason: MailFailure }
    >();
  });
});

describe("AL1, TA1, EM1 the source files of src/alerts import only src/core, types of src/reconcile and src/tax, and in mail-*.ts two built-ins", () => {
  const SOURCES = moduleSources("alerts");

  it("only their own files and the index.ts of src/core, src/reconcile and src/tax: no package, and a node: built-in only in mail-*.ts", () => {
    const specifiers = SOURCES.flatMap(({ file, text }) =>
      importSpecifiers(text).map((specifier) => ({ file, specifier })),
    );
    const allowedIn = (file: string): readonly string[] =>
      isMailFile(file) ? Object.keys(MAIL_BUILTINS) : [CORE, ...Object.values(TYPES_ONLY)];
    expect(specifiers.length).toBeGreaterThan(0);
    expect(
      specifiers.filter(
        ({ file, specifier }) => !allowedIn(file).includes(specifier) && !OWN_FILE.test(specifier),
      ),
    ).toEqual([]);
    expect(SOURCES.filter(({ text }) => hasComputedImport(text)).map(({ file }) => file)).toEqual(
      [],
    );
  });

  it.each(["reconcile", "tax"] as const)("from src/%s only types", (module) => {
    const { found, values } = importsFrom(TYPES_ONLY[module]);
    expect(found).toBeGreaterThan(0);
    expect(values).toEqual([]);
  });

  it.each(["node:tls", "node:stream"] as const)(
    "EM1 mail-*.ts import from %s, and of its values only those that the SPEC names",
    (builtin) => {
      const { found, values } = importsFrom(builtin);
      expect(found).toBeGreaterThan(0);
      const names = new Set(values.map(({ name }) => name));
      expect([...names].sort()).toEqual(MAIL_BUILTINS[builtin]);
      expect(values.filter(({ file }) => !isMailFile(file))).toEqual([]);
    },
  );
});

describe("AL1, EM1 the module uses no network, timer or clock, except setTimeout and clearTimeout in mail-*.ts", () => {
  const MAIL_TIMERS = new Set(["setTimeout", "clearTimeout"]);
  const FORBIDDEN = new Set([
    ...MAIL_TIMERS,
    "process",
    "globalThis",
    "fetch",
    "XMLHttpRequest",
    "WebSocket",
    "EventSource",
    "setInterval",
    "setImmediate",
    "performance",
    "Temporal",
  ]);

  it("no source file names one of them, and none reads the time from Date", () => {
    const uses: string[] = [];
    const sources = moduleSources("alerts");
    expect(sources.map(({ file }) => file)).toContain("src/alerts/index.ts");
    for (const { file, text } of sources) {
      for (const node of nodesOf(file, text)) {
        if (ts.isIdentifier(node) && FORBIDDEN.has(node.text))
          if (!isMailFile(file) || !MAIL_TIMERS.has(node.text)) uses.push(`${file}: ${node.text}`);
        const isDate = (e: ts.Node): boolean => ts.isIdentifier(e) && e.text === "Date";
        if (ts.isNewExpression(node) && isDate(node.expression) && !node.arguments?.length)
          uses.push(`${file}: new Date()`);
        if (ts.isCallExpression(node) && isDate(node.expression)) uses.push(`${file}: Date()`);
        if (
          ts.isPropertyAccessExpression(node) &&
          isDate(node.expression) &&
          node.name.text === "now"
        )
          uses.push(`${file}: Date.now`);
      }
    }
    expect(uses).toEqual([]);
  });

  it("EM1 mail-*.ts name no other timer and no source of random bytes", () => {
    const mailFiles = moduleSources("alerts").filter(({ file }) => isMailFile(file));
    expect(mailFiles.length).toBeGreaterThan(0);
    const others = new Set(["AbortSignal", "crypto"]);
    const isRandom = (node: ts.Node): boolean =>
      ts.isPropertyAccessExpression(node) && node.getText() === "Math.random";
    const uses = mailFiles.flatMap(({ file, text }) =>
      nodesOf(file, text).flatMap((node) =>
        (ts.isIdentifier(node) && others.has(node.text)) || isRandom(node)
          ? [`${file}: ${node.getText()}`]
          : [],
      ),
    );
    expect(uses).toEqual([]);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("the result depends on the argument `now` and not on the time of the clock", () => {
    const end = "2026-03-15T22:30:00.000Z";
    for (const clock of ["2020-01-01T00:00:00Z", "2026-03-14T00:00:00Z", "2040-01-01T00:00:00Z"]) {
      vi.useFakeTimers({ now: at(clock) });
      expect(
        consentAlerts([consent("c1", end)], RULES, at("2026-03-12T12:00:00Z")),
        clock,
      ).toStrictEqual({ due: [ALERT.ending(3, "c1")], over: [] });
    }
  });
});
