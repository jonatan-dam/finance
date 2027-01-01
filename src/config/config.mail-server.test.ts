// T162 config: the mail server that sends the alerts, `alerts.mail_server` (src/config/SPEC.md
// § Acceptance criteria › Alert mail server, MS2–MS11; MS1 is about the approved tests, and MS12 is in
// config.mail-server-types.test.ts and config.mail-server.properties.test.ts).
//
// Every case starts from fixtures/config/valid.json, whose `alerts` has no `mail_server` and which has no
// `backup` and no `actual.encryption_password_ref`. Every value is synthetic.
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
const SECTION = "alerts.mail_server";
const PASSWORD_REF = `${SECTION}.password_ref`;
const STORE_KEY_REF = "store.key_ref";

/** `V` of the criteria. */
const V = {
  host: "mail.example.com",
  port: 465,
  user: "app-user",
  from: "finance@example.com",
  password_ref: "secret:mail-password",
};
type Field = keyof typeof V;
const FIELDS: readonly Field[] = ["host", "port", "user", "from", "password_ref"];

/** `a×n` of the criteria: the letter `a` written `n` times. */
const a = (n: number) => "a".repeat(n);

/** A value as it is shown in a test name: a long run of `a` as [a×n], U+007F escaped, and -0 apart from 0. */
const show = (value: Json) =>
  Object.is(value, -0)
    ? "-0"
    : JSON.stringify(value)
        .replace(/a{20,}/g, (run) => `[a×${String(run.length)}]`)
        .replaceAll("\u007f", "\\u007f");

/** Parses the fixture with `alerts.mail_server` set to `section`, after the other `edits` (path → value). */
function parseWith(section: Json, edits: JsonObject = {}): ConfigResult<InstanceConfig> {
  const c = validConfig();
  for (const [path, value] of Object.entries(edits)) setAt(c, path, value);
  setAt(c, SECTION, section);
  return parseConfig(c, FILE);
}

/** `V` without one field. */
const withoutField = (field: Field): JsonObject =>
  Object.fromEntries(Object.entries(V).filter(([key]) => key !== field));

/** Exactly one `invalid-schema` issue at each of `paths`, and no other issue. */
function expectIssuesAt(result: ConfigResult<InstanceConfig>, paths: readonly string[]): void {
  const found = issuesOf(result).map(({ kind, path }) => `${kind} at ${path}`);
  expect(found.sort()).toEqual(paths.map((path) => `invalid-schema at ${path}`).sort());
}

/** "Rejected at" of the criteria: exactly one issue, `invalid-schema`, at `path`. */
const expectRejectedAt = (result: ConfigResult<InstanceConfig>, path: string) => {
  expectIssuesAt(result, [path]);
};

/** The config loads, and the returned object is the same as `section`. */
const expectReturned = (section: JsonObject, edits: JsonObject = {}) => {
  expect(valueOf(parseWith(section, edits)).alerts.mail_server).toStrictEqual(section);
};

/** One test per accepted value of a field, and one per rejected value. */
function describeField(field: Field, accepted: readonly Json[], rejected: readonly Json[]): void {
  for (const value of accepted) {
    it(`accepts ${show(value)} and returns it unchanged`, () => {
      expectReturned({ ...V, [field]: value });
    });
  }
  for (const value of rejected) {
    it(`rejects ${show(value)} at ${SECTION}.${field}`, () => {
      expectRejectedAt(parseWith({ ...V, [field]: value }), `${SECTION}.${field}`);
    });
  }
}

describe("MS2: config/example.json carries the object and loads with it", () => {
  it("the example has alerts.mail_server equal to V", () => {
    const raw = readJson("config/example.json") as JsonObject;
    expect(raw._synthetic).toBe(true);
    expect((raw.alerts as JsonObject).mail_server).toStrictEqual(V);
  });

  it("the example loads with ok: true, and the returned object deep-equals V", () => {
    const { alerts } = valueOf(loadConfig(repoPath("config/example.json")));
    expect(alerts.mail_server).toStrictEqual(V);
  });
});

describe("MS3: the object is optional and changes only its own key", () => {
  it("the fixture has no mail_server and loads; the returned alerts has no mail_server key", () => {
    const input = validConfig();
    expect("mail_server" in (input.alerts as JsonObject)).toBe(false);
    expect("backup" in input).toBe(false);
    expect("encryption_password_ref" in (input.actual as JsonObject)).toBe(false);
    expect("mail_server" in valueOf(parseConfig(input, FILE)).alerts).toBe(false);
  });

  it("with V the returned object deep-equals V, and the rest of the returned config is the same as without it", () => {
    const without = valueOf(parseConfig(validConfig(), FILE));
    const config = valueOf(parseWith(V));
    expect(config.alerts.mail_server).toStrictEqual(V);
    expect(config).toStrictEqual({ ...without, alerts: { ...without.alerts, mail_server: V } });
  });
});

describe("MS4: host is a mail host name", () => {
  const longest = [a(63), a(63), a(63), a(61)].join(".");
  const tooLong = [a(63), a(63), a(63), a(62)].join(".");

  it("a name of 253 characters is accepted, and one of 254 is rejected", () => {
    expect([longest.length, tooLong.length]).toEqual([253, 254]);
    expectReturned({ ...V, host: longest });
    expectRejectedAt(parseWith({ ...V, host: tooLong }), `${SECTION}.host`);
  });

  describeField(
    "host",
    [
      "mail.example.com",
      "example.com",
      "1.example.com",
      "a-b.example.com",
      "xn--mail-0na.example.com",
      "mail.example.c0m",
      `${a(63)}.example.com`,
    ],
    [
      `${a(64)}.example.com`,
      "",
      "localhost",
      "mail",
      "Mail.example.com",
      "mail.example.com.",
      ".example.com",
      "mail..example.com",
      "-mail.example.com",
      "mail-.example.com",
      "ma_il.example.com",
      "måil.example.com",
      " mail.example.com",
      "mail.example.com\n",
      "mail.example.com:465",
      "https://mail.example.com",
      "mail.example.com/x",
      "192.0.2.1",
      "mail.example.123",
      "[::1]",
      1,
      null,
      true,
      [],
      {},
    ],
  );
});

describe("MS5: port is an integer from 1 to 65535", () => {
  describeField(
    "port",
    [1, 465, 587, 65535],
    [0, -0, -1, 65536, 465.5, 9007199254740992, "465", "", null, true, [465], {}],
  );
});

describe("MS6: user has 1 to 254 characters from U+0021 to U+007E", () => {
  describeField(
    "user",
    ["app-user", "a", "!", "~", "finance@example.com", 'a"b\\c', a(254)],
    [
      "",
      a(255),
      "app user",
      " app-user",
      "app-user\n",
      "app-user\r\nQUIT",
      "app\u0000user",
      "app\u007fuser",
      "brukår",
      1,
      null,
      true,
      [],
      {},
    ],
  );
});

describe("MS7: from is a sender address", () => {
  const longest = `${a(64)}@${[a(63), a(63), a(61)].join(".")}`;
  const tooLong = `${a(64)}@${[a(63), a(63), a(62)].join(".")}`;

  it("an address of 254 characters is accepted, and one of 255 is rejected", () => {
    expect([longest.length, tooLong.length]).toEqual([254, 255]);
    expectReturned({ ...V, from: longest });
    expectRejectedAt(parseWith({ ...V, from: tooLong }), `${SECTION}.from`);
  });

  describeField(
    "from",
    [
      "finance@example.com",
      "a@example.com",
      "Finance.App+x@Mail.Example.COM",
      ".finance..app.@example.com",
      `${a(64)}@example.com`,
    ],
    [
      `${a(65)}@example.com`,
      "",
      "finance",
      "finance@",
      "@example.com",
      "finance@localhost",
      "finance@example.com.",
      "finance@-mail.example.com",
      "finance@ex_ample.com",
      "finance@mail.example.123",
      "finance@[192.0.2.1]",
      "a@b@example.com",
      "<finance@example.com>",
      "App <finance@example.com>",
      '"a b"@example.com',
      "fin ance@example.com",
      " finance@example.com",
      "finance@example.com\n",
      "finance@example.com\r\nX: y",
      "finånce@example.com",
      "finance@exåmple.com",
      1,
      null,
      true,
      [],
      {},
    ],
  );

  // Every character of the list in § Sender address, alone before the @.
  for (const [name, characters, count] of [
    ["letter A–Z", "ABCDEFGHIJKLMNOPQRSTUVWXYZ", 26],
    ["letter a–z", "abcdefghijklmnopqrstuvwxyz", 26],
    ["digit 0–9", "0123456789", 10],
  ] as const) {
    it(`accepts each ${name} alone before @example.com and returns it unchanged`, () => {
      expect(new Set(characters).size).toBe(count);
      for (const character of characters) {
        expectReturned({ ...V, from: `${character}@example.com` });
      }
    });
  }
  for (const character of ".!#$%&'*+/=?^_`{|}~-") {
    it(`accepts the character ${character} alone before @example.com and returns it unchanged`, () => {
      expectReturned({ ...V, from: `${character}@example.com` });
    });
  }
});

describe("MS8: password_ref is a secret reference", () => {
  describeField(
    "password_ref",
    [V.password_ref],
    ["zz-plain-password", "secret:", "secret:Mail", "mail-password", "", 1, null, true, [], {}],
  );
});

describe("MS9: password_ref names a secret of its own", () => {
  const BACKUP_KEY_REF = "backup.key_ref";
  /** The optional fields with a reference, so that the config has all nine references of the rule. */
  const allReferences: JsonObject = {
    backup: { dir: "/var/lib/example-app/backups", key_ref: "secret:backup-key" },
    "actual.encryption_password_ref": "secret:actual-encryption",
  };

  it("V loads next to the nine other references", () => {
    expectReturned(V, allReferences);
  });

  for (const [path, reference] of [
    ["banks[0].credentials_ref", "secret:bank-a"],
    ["banks[1].credentials_ref", "secret:bank-b"],
    ["actual.budget_ref", "secret:actual-budget"],
    ["actual.api_key_ref", "secret:actual-key"],
    ["actual.encryption_password_ref", "secret:actual-encryption"],
    ["store.path_ref", "secret:store-path"],
    [STORE_KEY_REF, "secret:store-key"],
    [BACKUP_KEY_REF, "secret:backup-key"],
    ["planner_web.baseline_path_ref", "secret:planner-baseline-path"],
  ] as const) {
    it(`${reference}, which ${path} names, is rejected at ${PASSWORD_REF}`, () => {
      const c = validConfig();
      for (const [edited, value] of Object.entries(allReferences)) setAt(c, edited, value);
      expect(getAt(c, path)).toBe(reference);
      setAt(c, SECTION, { ...V, password_ref: reference });
      expectRejectedAt(parseConfig(c, FILE), PASSWORD_REF);
    });
  }

  it(`equal to both actual.budget_ref and actual.api_key_ref, it is one issue, at ${PASSWORD_REF}`, () => {
    const edits = {
      "actual.budget_ref": V.password_ref,
      "actual.api_key_ref": V.password_ref,
    };
    expectRejectedAt(parseWith(V, edits), PASSWORD_REF);
  });

  it(`equal to both ${BACKUP_KEY_REF} and ${STORE_KEY_REF}, there are exactly two issues, at ${BACKUP_KEY_REF} and ${PASSWORD_REF}`, () => {
    const edits = {
      ...allReferences,
      [BACKUP_KEY_REF]: V.password_ref,
      [STORE_KEY_REF]: V.password_ref,
    };
    expectIssuesAt(parseWith(V, edits), [BACKUP_KEY_REF, PASSWORD_REF]);
  });

  it(`secret:store-key with port 0 gives exactly two issues, at ${PASSWORD_REF} and ${SECTION}.port`, () => {
    const result = parseWith({ ...V, password_ref: "secret:store-key", port: 0 });
    expectIssuesAt(result, [PASSWORD_REF, `${SECTION}.port`]);
  });

  it(`abc in both gives exactly two issues, at ${PASSWORD_REF} and ${STORE_KEY_REF}`, () => {
    const result = parseWith({ ...V, password_ref: "abc" }, { [STORE_KEY_REF]: "abc" });
    expectIssuesAt(result, [PASSWORD_REF, STORE_KEY_REF]);
  });
});

describe("MS10: the five keys and the kind of the value", () => {
  for (const field of FIELDS) {
    it(`V without ${field} is rejected at ${SECTION}.${field}`, () => {
      expectRejectedAt(parseWith(withoutField(field)), `${SECTION}.${field}`);
    });
  }

  it("{} gives exactly five issues, one at each field", () => {
    expectIssuesAt(
      parseWith({}),
      FIELDS.map((field) => `${SECTION}.${field}`),
    );
  });

  for (const value of [null, [], [V], "mail.example.com", "", 465, true, false] satisfies Json[]) {
    it(`${show(value)} is rejected at ${SECTION}`, () => {
      expectRejectedAt(parseWith(value), SECTION);
    });
  }

  for (const key of [
    "secure",
    "starttls",
    "reject_unauthorized",
    "tls",
    "ca",
    "servername",
    "password",
    "_comment",
  ]) {
    for (const value of [true, false, "x"]) {
      it(`V with the extra key ${key}: ${show(value)} is rejected at ${SECTION}.${key}`, () => {
        expectRejectedAt(parseWith({ ...V, [key]: value }), `${SECTION}.${key}`);
      });
    }
  }

  // The first pair is MS10; the second is in the table of § Synthetic examples.
  for (const [wrong, field] of [
    ["username", "user"],
    ["password", "password_ref"],
  ] as const) {
    it(`V with ${wrong} in place of ${field} gives exactly two issues, at ${SECTION}.${wrong} and ${SECTION}.${field}`, () => {
      expectIssuesAt(parseWith({ ...withoutField(field), [wrong]: "x" }), [
        `${SECTION}.${wrong}`,
        `${SECTION}.${field}`,
      ]);
    });
  }

  for (const path of ["alerts.mail_servers", "mail_server"]) {
    it(`V as ${path} is rejected there`, () => {
      expectRejectedAt(parseConfig(setAt(validConfig(), path, V), FILE), path);
    });
  }
});

describe("MS11: no other rule; the config loads and the object is returned unchanged", () => {
  it("user and from both equal to alerts.to", () => {
    const to = "alerts@example.com";
    expect(getAt(validConfig(), "alerts.to")).toBe(to);
    expectReturned({ ...V, user: to, from: to });
  });

  it("from in another domain than host", () => {
    expectReturned({ ...V, from: "a@other.example" });
  });

  it("port 25", () => {
    expectReturned({ ...V, port: 25 });
  });
});

describe("MS11: all problems are reported together, and no message contains a value", () => {
  const shared = "secret:zz-distinct-shared-zz";
  const badValues = {
    host: "zz-distinct-host-zz",
    port: 987654.5,
    user: "zz distinct user zz",
    from: "zz-distinct-from-zz",
    password_ref: "zz-distinct-ref-zz",
    password: "zz-distinct-password-zz",
  };
  const badPaths = Object.keys(badValues).map((key) => `${SECTION}.${key}`);
  const parseBadValues = () => parseWith(badValues, { version: 2 });
  const parseShared = () => parseWith({ ...V, password_ref: shared }, { [STORE_KEY_REF]: shared });

  it("version 2 with six bad keys gives exactly seven issues, at version and at each key", () => {
    expect(badPaths).toHaveLength(6);
    expectIssuesAt(parseBadValues(), ["version", ...badPaths]);
  });

  it(`one distinct secret in ${STORE_KEY_REF} and password_ref is rejected at ${PASSWORD_REF}`, () => {
    expectRejectedAt(parseShared(), PASSWORD_REF);
  });

  for (const [name, parse, paths] of [
    ["the six bad values", parseBadValues, badPaths],
    ["the shared secret", parseShared, [PASSWORD_REF]],
  ] as const) {
    it(`no issue message and no formatConfigIssues line shows ${name}`, () => {
      const issues = issuesOf(parse());
      // The values must have reached their own rules; otherwise this test would show nothing.
      expect(issues.map(({ path }) => path)).toEqual(expect.arrayContaining([...paths]));
      const texts = [
        ...issues.map(({ message }) => message),
        ...formatConfigIssues({ issues }).split("\n"),
      ];
      for (const text of texts) {
        for (const mark of ["zz-distinct", "zz distinct", "987654.5"]) {
          expect(text).not.toContain(mark);
        }
      }
    });
  }
});
