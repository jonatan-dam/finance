// T162 config, the property tests of criterion MS12: the invariants of `alerts.mail_server`
// (src/config/SPEC.md § Invariants › Property-test invariants (T162)). The generators cover the object
// absent, valid and with one invalid field, integers inside, at and outside both limits of `port`, and
// strings near the edge of each rule. Every value is synthetic.
import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { issuesOf, validConfig, valueOf } from "../../tests/helpers/config.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { type Json, type JsonObject, setAt } from "../../tests/helpers/json.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import "../../tests/helpers/money.js"; // fixed fast-check seed and run count (fc.configureGlobal)
import type { ConfigResult, InstanceConfig } from "./index.js";
import { parseConfig } from "./index.js";

const FILE = "/synthetic/instance.json";
const SECTION = "alerts.mail_server";
const PASSWORD_REF = `${SECTION}.password_ref`;

const LOWER = Array.from("abcdefghijklmnopqrstuvwxyz");
const UPPER = Array.from("ABCDEFGHIJKLMNOPQRSTUVWXYZ");
const DIGITS = Array.from("0123456789");
const LABEL_ENDS = [...LOWER, ...DIGITS];
const LABEL_CHARACTERS = [...LABEL_ENDS, "-"];
/** The characters before the `@` of a sender address. */
const LOCAL_CHARACTERS = [...UPPER, ...LOWER, ...DIGITS, ...Array.from(".!#$%&'*+/=?^_`{|}~-")];
/** U+0021 to U+007E. */
const VISIBLE = Array.from({ length: 0x7e - 0x21 + 1 }, (_, i) => String.fromCharCode(0x21 + i));

// ---- Reference rules (SPEC § Validation rules (T162)) ----

const consistsOf = (s: string, characters: readonly string[]) =>
  Array.from(s).every((c) => characters.includes(c));

const isLabel = (s: string) =>
  s.length >= 1 &&
  s.length <= 63 &&
  consistsOf(s, LABEL_CHARACTERS) &&
  !s.startsWith("-") &&
  !s.endsWith("-");
const isHost = (x: unknown): x is string => {
  if (typeof x !== "string" || x.length > 253) return false;
  const labels = x.split(".");
  return labels.length >= 2 && labels.every(isLabel) && !consistsOf(labels.at(-1) ?? "", DIGITS);
};
const isPort = (x: unknown): x is number =>
  typeof x === "number" && Number.isInteger(x) && x >= 1 && x <= 65535;
const isUser = (x: unknown): x is string =>
  typeof x === "string" && x.length >= 1 && x.length <= 254 && consistsOf(x, VISIBLE);
const isFrom = (x: unknown): x is string => {
  if (typeof x !== "string" || x.length > 254) return false;
  const [local = "", domain = "", ...rest] = x.split("@");
  // Only the ASCII letters may be upper case; toLowerCase alone would also map U+212A to k.
  const lowered = domain.replace(/[A-Z]/g, (c) => c.toLowerCase());
  return (
    rest.length === 0 &&
    local.length >= 1 &&
    local.length <= 64 &&
    consistsOf(local, LOCAL_CHARACTERS) &&
    isHost(lowered)
  );
};
const isRef = (x: unknown): x is string =>
  typeof x === "string" && /^secret:[a-z0-9][a-z0-9-]*$/.test(x);

const RULES = { host: isHost, port: isPort, user: isUser, from: isFrom, password_ref: isRef };
type Field = keyof typeof RULES;
const FIELDS = ["host", "port", "user", "from", "password_ref"] as const satisfies Field[];

// ---- Generators: values of the fields ----

type MailServer = {
  readonly host: string;
  readonly port: number;
  readonly user: string;
  readonly from: string;
  readonly password_ref: string;
};

const textOf = (characters: readonly string[], minLength: number, maxLength: number) =>
  fc.string({ unit: fc.constantFrom(...characters), minLength, maxLength });

/** A label of exactly `length` characters. */
const labelOf = (length: number): fc.Arbitrary<string> =>
  length === 1
    ? fc.constantFrom(...LABEL_ENDS)
    : fc
        .tuple(
          fc.constantFrom(...LABEL_ENDS),
          textOf(LABEL_CHARACTERS, length - 2, length - 2),
          fc.constantFrom(...LABEL_ENDS),
        )
        .map((parts) => parts.join(""));
const labelArb = fc.oneof(
  fc.constantFrom("mail", "example", "1", "a-b", "xn--mail-0na"),
  fc.oneof(fc.constantFrom(1, 2, 63), fc.integer({ min: 1, max: 63 })).chain(labelOf),
);
/** A host with labels of exactly these lengths. */
const hostOf = (...lengths: readonly number[]): fc.Arbitrary<string> =>
  fc
    .tuple(...lengths.map(labelOf))
    .map((labels) => labels.join("."))
    .filter(isHost);
const shortHostArb = fc
  .array(labelArb, { minLength: 2, maxLength: 4 })
  .map((labels) => labels.join("."))
  .filter(isHost);
/** Mail host names; two labels, 253 characters and 127 labels are common. */
const hostArb = fc.oneof(
  { weight: 5, arbitrary: shortHostArb },
  { weight: 1, arbitrary: hostOf(63, 63, 63, 61) },
  { weight: 1, arbitrary: hostOf(...Array.from({ length: 127 }, () => 1)) },
);

const portArb = fc.oneof(
  fc.constantFrom(1, 2, 465, 65534, 65535),
  fc.integer({ min: 1, max: 65535 }),
);

const userArb = fc.oneof(
  fc.constantFrom("app-user", "!", "~", "finance@example.com", "<app>"),
  textOf(VISIBLE, 1, 254),
  textOf(VISIBLE, 1, 1),
  textOf(VISIBLE, 254, 254),
);

const localArb = fc.oneof(
  fc.constantFrom("finance", "a", ".", ".finance..app."),
  textOf(LOCAL_CHARACTERS, 1, 64),
  textOf(LOCAL_CHARACTERS, 64, 64),
);
const fromOf = (locals: fc.Arbitrary<string>, hosts: fc.Arbitrary<string>) =>
  fc.tuple(locals, hosts).map((parts) => parts.join("@"));
/** Sender addresses; letters in upper case after the `@` and 254 characters in all are common. */
const fromArb = fc
  .oneof(
    { weight: 2, arbitrary: fromOf(localArb, shortHostArb) },
    { weight: 2, arbitrary: fromOf(localArb, fc.mixedCase(shortHostArb)) },
    { weight: 1, arbitrary: fromOf(textOf(LOCAL_CHARACTERS, 64, 64), hostOf(63, 63, 61)) },
    { weight: 1, arbitrary: fromOf(textOf(LOCAL_CHARACTERS, 1, 1), hostOf(63, 63, 63, 60)) },
  )
  .filter(isFrom);

/** Names of secrets, from one character up. */
const nameArb = fc.oneof(
  fc.constantFrom("a", "0", "a-", "mail-password", "store-key"),
  fc.stringMatching(/^[a-z0-9][a-z0-9-]{0,30}$/),
);
const refTo = (name: string) => `secret:${name}`;

/** Any JSON value; a short one of each kind is common, so that every kind occurs. */
const jsonArb: fc.Arbitrary<Json> = fc.oneof(
  fc.constantFrom<Json[]>(null, true, false, 0, 1, "x", [], {}),
  fc.jsonValue().map((value) => value as Json),
);

/** U+212A, which `toLowerCase` and a case-insensitive Unicode pattern take for a k. */
const KELVIN = "\u212a";
/** `text` with one character or line break that no field allows, at any place. */
const withBadCharacter = (texts: fc.Arbitrary<string>) =>
  fc
    .tuple(
      texts,
      fc.nat({ max: 300 }),
      fc.constantFrom(" ", "\n", "\r\n", "\t", "\u0000", "\u007f", "\u0080", "\u00a0", "å", KELVIN),
    )
    .map(([text, at, bad]) => {
      const place = at % (text.length + 1);
      return text.slice(0, place) + bad + text.slice(place);
    });
const withLineBreakAtTheEnd = (texts: fc.Arbitrary<string>) =>
  fc.tuple(texts, fc.constantFrom("\n", "\r", "\r\n")).map((parts) => parts.join(""));

/** Names that are almost mail host names, in lower case. */
const nearHostArb = fc.oneof(
  labelArb,
  hostOf(63, 63, 63, 61).map((host) => `${host}a`),
  labelOf(64).map((label) => `${label}.example.com`),
  shortHostArb.map((host) => `${host}.`),
  shortHostArb.map((host) => `.${host}`),
  shortHostArb.map((host) => host.replace(".", "..")),
  shortHostArb.map((host) => `-${host}`),
  shortHostArb.map((host) => host.replace(".", "-.")),
  shortHostArb.map((host) => `${host}-`),
  shortHostArb.map((host) => host.replace(".", "_.")),
  shortHostArb.map((host) => `${host}:465`),
  fc.tuple(shortHostArb, textOf(DIGITS, 1, 3)).map((parts) => parts.join(".")),
  fc.constantFrom("192.0.2.1", "[::1]", "localhost", ""),
);

/** JSON values that break the rule of one field; values close to a valid one are common. */
const invalidValueArbs: Readonly<Record<Field, fc.Arbitrary<Json>>> = {
  host: fc
    .oneof(
      { weight: 4, arbitrary: nearHostArb },
      { weight: 1, arbitrary: fc.mixedCase(shortHostArb) },
      { weight: 2, arbitrary: withBadCharacter(shortHostArb) },
      { weight: 1, arbitrary: withLineBreakAtTheEnd(shortHostArb) },
      { weight: 2, arbitrary: fc.oneof(jsonArb, fc.array(shortHostArb, { maxLength: 1 })) },
    )
    .filter((value) => !isHost(value)),
  port: fc
    .oneof(
      fc.constantFrom<Json[]>(0, -0, -1, 65536, 1.5, 65535.5, 0.5, 2 ** 53, "", null, true, {}),
      fc.maxSafeInteger(),
      fc.double({ noNaN: true, noDefaultInfinity: true }),
      portArb.map(String),
      portArb.map((port) => [port]),
      jsonArb,
    )
    .filter((value) => !isPort(value)),
  user: fc
    .oneof(
      { weight: 1, arbitrary: fc.constant("") },
      { weight: 2, arbitrary: textOf(VISIBLE, 255, 255) },
      { weight: 3, arbitrary: withBadCharacter(textOf(VISIBLE, 1, 20)) },
      { weight: 2, arbitrary: withLineBreakAtTheEnd(userArb) },
      { weight: 2, arbitrary: jsonArb },
    )
    .filter((value) => !isUser(value)),
  from: fc
    .oneof(
      { weight: 3, arbitrary: fromOf(localArb, nearHostArb) },
      { weight: 2, arbitrary: fromOf(textOf(LOCAL_CHARACTERS, 64, 64), hostOf(63, 63, 62)) },
      { weight: 1, arbitrary: fromOf(textOf(LOCAL_CHARACTERS, 65, 65), shortHostArb) },
      {
        weight: 1,
        arbitrary: fromOf(fc.constantFrom("", "a@b", "<a", '"a"', "a,b"), shortHostArb),
      },
      { weight: 1, arbitrary: fromArb.map((from) => `App <${from}>`) },
      { weight: 1, arbitrary: shortHostArb },
      { weight: 2, arbitrary: withBadCharacter(fromArb) },
      { weight: 1, arbitrary: shortHostArb.map((host) => `finance@${KELVIN}${host}`) },
      { weight: 1, arbitrary: withLineBreakAtTheEnd(fromArb) },
      { weight: 2, arbitrary: jsonArb },
    )
    .filter((value) => !isFrom(value)),
  password_ref: fc
    .oneof(
      nameArb,
      nameArb.map((name) => refTo(`-${name}`)),
      nameArb.map((name) => refTo(`${name}_`)),
      nameArb.map((name) => refTo(`${name}A`)),
      nameArb.map((name) => ` ${refTo(name)}`),
      nameArb.map((name) => `${refTo(name)}\n`),
      fc.constantFrom<Json[]>("", "secret:", null, [], {}),
      jsonArb,
    )
    .filter((value) => !isRef(value)),
};

// ---- Generators: whole configs ----

/** The nine other references of the rule "a secret of its own". */
const OTHER_REFERENCES = [
  "banks[0].credentials_ref",
  "banks[1].credentials_ref",
  "actual.budget_ref",
  "actual.api_key_ref",
  "actual.encryption_password_ref",
  "store.path_ref",
  "store.key_ref",
  "backup.key_ref",
  "planner_web.baseline_path_ref",
] as const;
/** The name that the config gives to the other reference with this index; each has a name of its own. */
const otherName = (index: number) => `other-reference-${String(index)}`;
const OTHER_NAMES = OTHER_REFERENCES.map((_, index) => otherName(index));
/** Names for `password_ref` that no other reference has. */
const freeNameArb = nameArb.filter((name) => !OTHER_NAMES.includes(name));

/** A valid object for a config in which the other references have OTHER_NAMES. */
const mailServerArb: fc.Arbitrary<MailServer> = fc.record(
  {
    host: hostArb,
    port: portArb,
    user: userArb,
    from: fromArb,
    password_ref: freeNameArb.map(refTo),
  },
  { noNullPrototype: true },
);

const fieldArb = fc.constantFrom(...FIELDS);
/** One field and a value that breaks its rule. */
const invalidFieldArb = fieldArb.chain((field) =>
  invalidValueArbs[field].map((value) => ({ field, value })),
);

/** The object absent (undefined), valid, with one invalid field, or with the secret of another field. */
const anySectionArb: fc.Arbitrary<JsonObject | undefined> = fc.oneof(
  { weight: 1, arbitrary: fc.constant(undefined) },
  { weight: 4, arbitrary: mailServerArb.map((server): JsonObject => ({ ...server })) },
  {
    weight: 3,
    arbitrary: fc
      .tuple(mailServerArb, invalidFieldArb)
      .map(([server, { field, value }]): JsonObject => ({ ...server, [field]: value })),
  },
  {
    weight: 1,
    arbitrary: fc
      .tuple(mailServerArb, fc.constantFrom(...OTHER_NAMES))
      .map(([server, name]): JsonObject => ({ ...server, password_ref: refTo(name) })),
  },
);

// ---- Building and reading configs ----

/** The synthetic fixture with all nine other references, and with `section` unless it is undefined. */
function configWith(section: Json | undefined): JsonObject {
  const c = validConfig();
  setAt(c, "backup", { dir: "/var/lib/example-app/backups", key_ref: "" });
  OTHER_REFERENCES.forEach((path, index) => setAt(c, path, refTo(otherName(index))));
  if (section !== undefined) setAt(c, SECTION, structuredClone(section));
  return c;
}
const parse = (section: Json | undefined): ConfigResult<InstanceConfig> =>
  parseConfig(configWith(section), FILE);

/** Kind and path of every issue, sorted; empty when the config is ok. */
const foundIssues = (result: ConfigResult<InstanceConfig>): string[] =>
  result.ok
    ? []
    : issuesOf(result)
        .map(({ kind, path }) => `${kind} at ${path}`)
        .sort();
/** Exactly one `invalid-schema` issue at each of `paths`, in the form of foundIssues. */
const issuesAt = (...paths: readonly string[]) =>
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

describe("MS12 property: in every ok config, alerts.mail_server is absent or valid", () => {
  it("it has exactly the five fields, each within its rule, and password_ref differs from every other reference", () => {
    const seen = { absent: 0, present: 0, rejected: 0 };
    fc.assert(
      fc.property(anySectionArb, (section) => {
        const result = parse(section);
        if (!result.ok) {
          seen.rejected += 1;
          return;
        }
        const { mail_server } = result.value.alerts;
        if (mail_server === undefined) {
          seen.absent += 1;
          expect("mail_server" in result.value.alerts).toBe(false);
          return;
        }
        seen.present += 1;
        expect(Object.keys(mail_server).sort()).toEqual([...FIELDS].sort());
        for (const field of FIELDS) {
          expect(RULES[field](mail_server[field]), `${field}: ${String(mail_server[field])}`).toBe(
            true,
          );
        }
        expect(OTHER_NAMES.map(refTo)).not.toContain(mail_server.password_ref);
      }),
    );
    expectAllSeen(seen);
  });
});

describe("MS12 property: the object is returned exactly as in the input", () => {
  it("present with the same values, or absent", () => {
    const seen = {
      absent: 0,
      longestHost: 0,
      hostWithTwoLabels: 0,
      hostWith127Labels: 0,
      lowestPort: 0,
      highestPort: 0,
      shortestUser: 0,
      longestUser: 0,
      longestFrom: 0,
      longestLocalPart: 0,
      upperCaseDomain: 0,
    };
    fc.assert(
      fc.property(fc.option(mailServerArb, { nil: undefined, freq: 9 }), (server) => {
        const { alerts } = valueOf(parse(server));
        if (server === undefined) {
          seen.absent += 1;
          expect("mail_server" in alerts).toBe(false);
          return;
        }
        const { host, port, user, from } = server;
        const [local = "", domain = ""] = from.split("@");
        if (host.length === 253) seen.longestHost += 1;
        if (host.split(".").length === 2) seen.hostWithTwoLabels += 1;
        if (host.split(".").length === 127) seen.hostWith127Labels += 1;
        if (port === 1) seen.lowestPort += 1;
        if (port === 65535) seen.highestPort += 1;
        if (user.length === 1) seen.shortestUser += 1;
        if (user.length === 254) seen.longestUser += 1;
        if (from.length === 254) seen.longestFrom += 1;
        if (local.length === 64) seen.longestLocalPart += 1;
        if (/[A-Z]/.test(domain)) seen.upperCaseDomain += 1;
        expect(alerts.mail_server).toStrictEqual(server);
      }),
    );
    expectAllSeen(seen);
  });
});

describe("MS12 property: no line break can get into host, user or from", () => {
  it("in every ok config they hold only U+0021 to U+007E, and host and from hold no < or >", () => {
    const seen = { accepted: 0, rejected: 0 };
    /** One of the three fields, often with a character that it does not allow. */
    const caseArb = fc.constantFrom("host", "user", "from").chain((field) => {
      const valid = { host: hostArb, user: userArb, from: fromArb }[field];
      return fc.record({
        server: mailServerArb,
        field: fc.constant(field),
        value: fc.oneof(
          valid,
          withBadCharacter(valid),
          withLineBreakAtTheEnd(valid),
          valid.map((text) => `<${text}>`),
        ),
      });
    });
    fc.assert(
      fc.property(caseArb, ({ server, field, value }) => {
        const result = parse({ ...server, [field]: value });
        if (!result.ok) {
          seen.rejected += 1;
          return;
        }
        seen.accepted += 1;
        const { mail_server } = result.value.alerts;
        if (mail_server === undefined) throw new Error("the object is not returned");
        const { host, user, from } = mail_server;
        for (const text of [host, user, from]) expect(text).toMatch(/^[\u0021-\u007e]+$/);
        for (const text of [host, from]) expect(text).not.toMatch(/[<>]/);
      }),
    );
    expectAllSeen(seen);
  });
});

describe("MS12 property: a safe integer is a valid port exactly from 1 to 65535", () => {
  it("ok from 1 to 65535, else exactly one issue, at alerts.mail_server.port", () => {
    const seen = { below: 0, zero: 0, one: 0, inside: 0, highest: 0, highestPlusOne: 0, above: 0 };
    const kindOf = (n: number): keyof typeof seen => {
      if (n < 0) return "below";
      if (n === 0) return "zero";
      if (n === 1) return "one";
      if (n < 65535) return "inside";
      if (n === 65535) return "highest";
      return n === 65536 ? "highestPlusOne" : "above";
    };
    const integerArb = fc
      .oneof(
        fc.constantFrom(-1, 0, 1, 65535, 65536),
        fc.constantFrom(Number.MIN_SAFE_INTEGER, Number.MAX_SAFE_INTEGER),
        fc.integer({ min: -100, max: 70_000 }),
        fc.maxSafeInteger(),
      )
      .filter((n) => !Object.is(n, -0));
    fc.assert(
      fc.property(mailServerArb, integerArb, (server, port) => {
        seen[kindOf(port)] += 1;
        const expected = port >= 1 && port <= 65535 ? [] : issuesAt(`${SECTION}.port`);
        expect(foundIssues(parse({ ...server, port }))).toEqual(expected);
      }),
    );
    expectAllSeen(seen);
  });
});

describe("MS12 property: a value that breaks the rule of its field is rejected at that field", () => {
  for (const field of FIELDS) {
    it(`any JSON value that breaks the rule of ${field}: exactly one issue, at ${SECTION}.${field}`, () => {
      const seen = { null: 0, boolean: 0, number: 0, string: 0, list: 0, object: 0 };
      fc.assert(
        fc.property(mailServerArb, invalidValueArbs[field], (server, value) => {
          seen[jsonKind(value)] += 1;
          expect(foundIssues(parse({ ...server, [field]: value }))).toEqual(
            issuesAt(`${SECTION}.${field}`),
          );
        }),
      );
      expectAllSeen(seen);
    });
  }

  it(`any JSON value that is no object as mail_server: exactly one issue, at ${SECTION}`, () => {
    const seen = { null: 0, boolean: 0, number: 0, string: 0, list: 0 };
    const noObjectArb = fc
      .oneof(
        fc.constantFrom<Json[]>(null, true, false, 0, "", []),
        mailServerArb.map((server) => [{ ...server }]),
        mailServerArb.map((server) => JSON.stringify(server)),
        jsonArb,
      )
      .filter((value) => jsonKind(value) !== "object");
    fc.assert(
      fc.property(noObjectArb, (value) => {
        const kind = jsonKind(value);
        if (kind !== "object") seen[kind] += 1;
        expect(foundIssues(parse(value))).toEqual(issuesAt(SECTION));
      }),
    );
    expectAllSeen(seen);
  });
});

describe("MS12 property: password_ref and another reference are accepted exactly when their names differ", () => {
  /** Two names; equal ones, and ones where a name only adds characters to the other, are common. */
  const namesArb = fc.oneof(
    freeNameArb.map((name): [string, string] => [name, name]),
    freeNameArb.map((name): [string, string] => [name, `${name}-2`]),
    freeNameArb.map((name): [string, string] => [`${name}-2`, name]),
    fc.tuple(freeNameArb, freeNameArb),
  );

  for (const path of OTHER_REFERENCES) {
    it(`${path}: ok when m and n differ, else exactly one issue, at ${PASSWORD_REF}`, () => {
      const seen = { equal: 0, different: 0 };
      fc.assert(
        fc.property(mailServerArb, namesArb, (server, [m, n]) => {
          seen[m === n ? "equal" : "different"] += 1;
          const c = configWith({ ...server, password_ref: refTo(m) });
          setAt(c, path, refTo(n));
          expect(foundIssues(parseConfig(c, FILE))).toEqual(m === n ? issuesAt(PASSWORD_REF) : []);
        }),
      );
      expectAllSeen(seen);
    });
  }
});

describe("MS12 property: an unknown key in the object is rejected at that key", () => {
  it("a key of 1 to 64 letters a–z: exactly one issue, at that key", () => {
    const seen = { oneLetter: 0, longest: 0, otherLength: 0 };
    const keyArb = fc
      .oneof(
        fc.constantFrom("secure", "starttls", "username", "constructor"),
        textOf(LOWER, 1, 64),
        textOf(LOWER, 1, 1),
        textOf(LOWER, 64, 64),
      )
      .filter((key) => !FIELDS.some((field) => field === key));
    fc.assert(
      fc.property(mailServerArb, keyArb, jsonArb, (server, key, value) => {
        if (key.length === 1) seen.oneLetter += 1;
        else if (key.length === 64) seen.longest += 1;
        else seen.otherLength += 1;
        expect(foundIssues(parse({ ...server, [key]: value }))).toEqual(
          issuesAt(`${SECTION}.${key}`),
        );
      }),
    );
    expectAllSeen(seen);
  });
});

describe("MS12 property: removing mail_server from a valid config changes nothing else", () => {
  it("the config stays valid, and the rest of the returned config is the same", () => {
    fc.assert(
      fc.property(mailServerArb, (server) => {
        const before = valueOf(parse(server));
        const after = valueOf(parse(undefined));
        expect("mail_server" in after.alerts).toBe(false);
        expect(before).toStrictEqual({
          ...after,
          alerts: { ...after.alerts, mail_server: server },
        });
      }),
    );
  });
});

describe("MS12 property: validity does not depend on how from and user relate to alerts.to", () => {
  /** Addresses that are valid by the rule of alerts.to, and also as `from` and as `user`. */
  const addressArb = fc
    .tuple(
      fc.stringMatching(/^[a-z0-9]{1,20}$/),
      fc.constantFrom("example.com", "mail.example.com", "other.example"),
    )
    .map((parts) => parts.join("@"));
  /** A valid object, or one with an invalid field other than `from` and `user`. */
  const sectionArb = fc.oneof(
    mailServerArb.map((server) => ({ server, broken: undefined })),
    fc
      .tuple(mailServerArb, fc.constantFrom("host", "port", "password_ref"))
      .chain(([server, field]) =>
        invalidValueArbs[field].map((value) => ({ server, broken: { field, value } })),
      ),
  );
  const changeArb = fc.oneof(
    addressArb.map((value) => ({ path: "alerts.to", value })),
    fromArb.map((value) => ({ path: `${SECTION}.from`, value })),
    userArb.map((value) => ({ path: `${SECTION}.user`, value })),
  );

  it("changing one of the three to another valid value, often to one that is equal, adds or removes no issue", () => {
    const seen = {
      validObject: 0,
      brokenObject: 0,
      changedTo: 0,
      changedFrom: 0,
      changedUser: 0,
      becameEqual: 0,
      stoppedBeingEqual: 0,
    };
    const caseArb = fc.record({
      section: sectionArb,
      to: addressArb,
      startEqual: fc.boolean(),
      change: changeArb,
      changeToEqual: fc.boolean(),
    });
    fc.assert(
      fc.property(caseArb, ({ section, to, startEqual, change, changeToEqual }) => {
        const { server, broken } = section;
        // `from` and `user` start equal to alerts.to, or as generated.
        const { from, user } = startEqual ? { from: to, user: to } : server;
        const c = configWith({
          ...server,
          from,
          user,
          ...(broken === undefined ? {} : { [broken.field]: broken.value }),
        });
        setAt(c, "alerts.to", to);
        const paths = broken === undefined ? [] : [`${SECTION}.${broken.field}`];
        seen[broken === undefined ? "validObject" : "brokenObject"] += 1;
        expect(foundIssues(parseConfig(c, FILE))).toEqual(issuesAt(...paths));

        // A change that makes two of the three equal: `from` or `user` becomes alerts.to.
        const toEqual = changeToEqual && change.path !== "alerts.to";
        const value = toEqual ? to : change.value;
        if (change.path === "alerts.to") seen.changedTo += 1;
        else if (change.path.endsWith("from")) seen.changedFrom += 1;
        else seen.changedUser += 1;
        if (!startEqual && toEqual) seen.becameEqual += 1;
        if (startEqual && value !== to) seen.stoppedBeingEqual += 1;
        setAt(c, change.path, value);
        expect(foundIssues(parseConfig(c, FILE))).toEqual(issuesAt(...paths));
      }),
    );
    expectAllSeen(seen);
  });
});
