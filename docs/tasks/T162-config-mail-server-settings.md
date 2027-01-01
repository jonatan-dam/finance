---
id: T162
title: "Config: the settings of the mail server for alerts"
module: config
type: feature
risk: security
spec: src/config/SPEC.md#alert-mail-server
allow_deps: false
depends_on: [T161]
paths: []
created: 2026-12-29
source: roadmap G5
---
## Goal
The instance config can name the mail submission server that sends the alerts: the host, the port, the user name, the sender address and a `secret:<name>` reference to the
password. This adds the settings that `src/alerts/SPEC.md` § Config options (T161) defines to the SPEC, schema and types of `src/config`, and to `config/example.json` with
synthetic values. A config without them stays valid, so no existing instance config breaks. The spec phase writes a new section in `src/config/SPEC.md` first, because that
SPEC rejects unknown keys.

Not in this task:
- Reading the settings or the password, and connecting to the server: T163 builds the sending, and the alert command has its own follow-up tasks.
- Deciding what a missing mail server means when an alert is due: that belongs to the alert command.
- A setting that allows STARTTLS, plain text or an unchecked certificate. There is none, and a key that looks like one is rejected as unknown.
- A change to `alerts.channel`, `alerts.to` or the other fields of `alerts`.

## Acceptance criteria (copied from the approved SPEC section)
From `src/config/SPEC.md` § Acceptance criteria, Alert mail server (T162).

Every case starts from `fixtures/config/valid.json`, which stays unchanged: its `alerts` has no `mail_server`, and it has no `backup` and no
`actual.encryption_password_ref`. `V` is `{"host": "mail.example.com", "port": 465, "user": "app-user", "from": "finance@example.com",
"password_ref": "secret:mail-password"}`. A case about a field sets `alerts.mail_server` to `V` with that field changed. `a×n` is the letter
`a` written `n` times. "Rejected at" a path means `ok: false` with exactly one issue, `invalid-schema`, at that path. "Exactly" a number of
issues at some paths means these and no others, all `invalid-schema`.

- [ ] MS1 Approved tests: no approved test, helper or fixture changes. If an approved test fails, the phase stops and reports it.
- [ ] MS2 Example: `config/example.json` has `alerts.mail_server` equal to `V`. It loads with `ok: true`, and the returned object deep-equals
      `V`.
- [ ] MS3 Absent and present: the fixture loads, and the returned `alerts` has no `mail_server` key (`in` is false). With `V` it loads, the
      returned object deep-equals `V`, and the rest of the returned config is the same as without it.
- [ ] MS4 `host` accepts, returned unchanged: `"mail.example.com"`, `"example.com"`, `"1.example.com"`, `"a-b.example.com"`,
      `"xn--mail-0na.example.com"`, `"mail.example.c0m"`, `a×63` + `".example.com"`, and the 253 characters of `a×63`, `a×63`, `a×63` and
      `a×61` joined by dots. It rejects the 254 characters of the same with `a×62` at the end, `a×64` + `".example.com"`, `""`, `"localhost"`,
      `"mail"`, `"Mail.example.com"`, `"mail.example.com."`, `".example.com"`, `"mail..example.com"`, `"-mail.example.com"`,
      `"mail-.example.com"`, `"ma_il.example.com"`, `"måil.example.com"`, `" mail.example.com"`, `"mail.example.com\n"` (a line break),
      `"mail.example.com:465"`, `"https://mail.example.com"`, `"mail.example.com/x"`, `"192.0.2.1"`, `"mail.example.123"`, `"[::1]"`, `1`,
      `null`, `true`, `[]` and `{}` at `alerts.mail_server.host`.
- [ ] MS5 `port` accepts `1`, `465`, `587` and `65535`, returned unchanged. It rejects `0`, `-0`, `-1`, `65536`, `465.5`,
      `9007199254740992`, `"465"`, `""`, `null`, `true`, `[465]` and `{}` at `alerts.mail_server.port`.
- [ ] MS6 `user` accepts `"app-user"`, `"a"`, `"!"`, `"~"`, `"finance@example.com"`, `"a\"b\\c"` (a quote and a backslash) and `a×254`,
      returned unchanged. It rejects `""`, `a×255`, `"app user"`, `" app-user"`, `"app-user\n"`, `"app-user\r\nQUIT"`, `"app\u0000user"`,
      `"app\u007fuser"`, `"brukår"`, `1`, `null`, `true`, `[]` and `{}` at `alerts.mail_server.user`.
- [ ] MS7 `from` accepts, returned unchanged: `"finance@example.com"`, `"a@example.com"`, `"Finance.App+x@Mail.Example.COM"`,
      `".finance..app.@example.com"`, each character of the list in "Sender address" alone before `@example.com`, `a×64` +
      `"@example.com"`, and the 254 characters of `a×64`, `@`, and `a×63`, `a×63` and `a×61` joined by dots. It rejects the 255 characters of
      the same with `a×62` at the end, `a×65` + `"@example.com"`, `""`, `"finance"`, `"finance@"`, `"@example.com"`, `"finance@localhost"`,
      `"finance@example.com."`, `"finance@-mail.example.com"`, `"finance@ex_ample.com"`, `"finance@mail.example.123"`, `"finance@[192.0.2.1]"`,
      `"a@b@example.com"`, `"<finance@example.com>"`, `"App <finance@example.com>"`, `"\"a b\"@example.com"`, `"fin ance@example.com"`,
      `" finance@example.com"`, `"finance@example.com\n"`, `"finance@example.com\r\nX: y"`, `"finånce@example.com"`, `"finance@exåmple.com"`,
      `1`, `null`, `true`, `[]` and `{}` at `alerts.mail_server.from`.
- [ ] MS8 `password_ref` rejects `"zz-plain-password"`, `"secret:"`, `"secret:Mail"`, `"mail-password"`, `""`, `1`, `null`, `true`, `[]` and
      `{}` at `alerts.mail_server.password_ref`.
- [ ] MS9 A secret of its own: with `V`, a valid `backup` (`key_ref` `"secret:backup-key"`) and `actual.encryption_password_ref`
      `"secret:actual-encryption"`, the config loads. With `password_ref` set to the value of each of the nine references there
      (`credentials_ref` of both banks and the seven other fields of the rule), it is rejected at `alerts.mail_server.password_ref`. With
      `backup.key_ref` and `store.key_ref` both equal to `password_ref`, there are exactly two issues, at `backup.key_ref` and
      `alerts.mail_server.password_ref`. With `password_ref` `"secret:store-key"`, which `store.key_ref` names, and `port` `0`, there are
      exactly two, at that field and at `alerts.mail_server.port`. With `password_ref` and `store.key_ref` both `"abc"`, there are exactly
      two, one at each.
- [ ] MS10 Keys and kind: `V` without any one field is rejected at `alerts.mail_server.<field>`, and `{}` gives exactly five issues, one at
      each. `null`, `[]`, `[V]`, `"mail.example.com"`, `""`, `465`, `true` and `false` are rejected at `alerts.mail_server`. `V` with one more
      key `secure`, `starttls`, `reject_unauthorized`, `tls`, `ca`, `servername`, `password` or `_comment` is rejected at that key's path,
      with the values `true`, `false` and `"x"`. `V` with `username` in place of `user` gives exactly two issues, at
      `alerts.mail_server.username` and `alerts.mail_server.user`. `V` as `alerts.mail_servers`, or as `mail_server` at the top level, is
      rejected there.
- [ ] MS11 No other rule, and no values: `V` loads with `user` and `from` both equal to `alerts.to`, with `from` `"a@other.example"`, and with
      port `25`. A config with `version` `2` and with `mail_server` `{"host": "zz-distinct-host-zz", "port": 987654.5, "user":
      "zz distinct user zz", "from": "zz-distinct-from-zz", "password_ref": "zz-distinct-ref-zz", "password": "zz-distinct-password-zz"}`
      gives exactly seven issues: at `version` and at each of the six keys. No issue `message` and no `formatConfigIssues` line contains
      `zz-distinct`, `zz distinct` or `987654.5`. With `password_ref` equal to `store.key_ref`, both `"secret:zz-distinct-shared-zz"`, no
      message and no line contains that name.
- [ ] MS12 Types, freezing and properties. Type-level test: `MailServerConfig` is exported from `src/config/index.ts` and has exactly the five
      required readonly fields, `host`, `user` and `from` of type `string`, `port: number` and `password_ref: SecretRef`;
      `Pick<AlertsConfig, "mail_server">` is exactly `{ readonly mail_server?: MailServerConfig }`. The returned object is frozen
      (`Object.isFrozen`). Property tests (fast-check) check every T162 invariant below; the generators cover the object absent, valid and
      with one invalid field, integers inside, at and outside both limits of `port`, and strings near the edge of each rule.

## Progress / hand-off (written by /end-session)
- **Phase and state:** implement phase done; all 4 steps of `docs/tasks/T162-plan.md` are built, without deviations.
- **Done in the implement phase:** commits "T162: schema of the mail server object", "T162: the mail password is a secret of its own" and
  "T162: mail server in the example config". All 2554 tests in `src/config` pass. MS1: since the tests phase, only the three files below
  changed in `src`, `tests`, `fixtures` and `config`.
- **Done in the plan phase:** the plan, with 4 steps and no open questions (commit "T162: hand-off plan").
- **Done in the tests phase:** the type `MailServerConfig` and the optional field `alerts.mail_server` as interface stubs, and three new test files (commit
  "T162: hand-off tests"):
  - `src/config/config.mail-server.test.ts`: MS2 to MS11, one test per value of the lists (the two longest `host` and `from` values are tested
    together with the first refused one), and from the SPEC text also one issue when `password_ref` equals two other references, and
    `password` in place of `password_ref`.
  - `src/config/config.mail-server-types.test.ts`: MS12, the types and freezing.
  - `src/config/config.mail-server.properties.test.ts`: MS12, every T162 invariant as a property test.
  - MS1 has no test of its own: no approved test, helper or fixture changed, and the proof runs all other tests too.
  - Proof: 228 tests in 3 files pass with the throwaway implementation. Shown to fail: 214 on the stubs, 14 on 29 deliberate faults, 0 by the
    type check only. Not checked (names that existed before): 0. Slow (over 1 s): none.
- **Next step:** the code review and the security pass, then the merge gate.
- **Failing checks:** `pnpm test`: B11 and B14 (9 tests in `src/actual-sync`), which fail inside the AI sandbox only; the other 19355 tests pass.
  So `pnpm check` as one command stops there in the sandbox. Each of its parts was run by itself instead (`pnpm test` in three shards), and all
  the others pass: types, lint, format, tools tests, golden, fixtures, secrets and public check.
- **Files changed:** in the implement phase `src/config/schema.ts`, `src/config/rules.ts`, `config/example.json`, `docs/STATUS.md` and this
  file; before it `docs/tasks/T162-plan.md`, `src/config/types.ts`, `src/config/index.ts` and the three test files above.

## Decisions and assumptions (with labels)
- The names, types, rules and defaults come from `src/alerts/SPEC.md` § Config options (T161) and are not chosen again here. If that section leaves one open, the spec phase picks
  the stricter reading and records it. [U]
- The settings are optional as a group: all that are required are there, or none is. [U]
- The password is only a `SecretRef`; a password written in the config itself is rejected, and no error message holds a value. [V] (`src/config/SPEC.md` § Validation rules, for
  secret fields)
- `fixtures/config/valid.json` stays without the settings, so it shows that an existing config stays valid. [U]
- Synthetic values use reserved example names only, such as `mail.example.com` and `alerts@example.com`. [U]
- The risk is security, because the settings decide which host gets a password. [U]

Decided in the spec phase, without an interview:
- The alerts SPEC did not say whether `password_ref` may name the secret of another field. The stricter reading is taken: it must differ from every other reference in the
  config, because this secret is sent to an outside server. The rule is now also in `src/alerts/SPEC.md` § Config options. [U]
- The rule is kept, and the older T060 and T117 rules that it limits get an exception, instead of leaving those two fields out of it: a backup
  key or a budget password sent to a mail server is what the rule is there to prevent. No config that loads today is rejected, because none has
  `mail_server`. [U]
- The rules of `src/alerts/SPEC.md` § Input are followed exactly and not made stricter: dots may be anywhere before the `@` of `from`, and only the last label of a host must
  not be all digits. [U]
- The type is exported as `MailServerConfig`, because `src/alerts` has a type `MailServer` without the reference. Whether the one fits the other is for T163 to check, since
  config may not import alerts. [U]
- No approved test should have to change: a search found no test that lists the keys of `alerts` or compares a whole returned `alerts` with its input. [L] (searched, not run)
- No new ADR, because ADR 0025 covers the choices, and no new fact, because the limits are technical. [U]
- 12 acceptance criteria, so no split. [U]
- `docs/runbooks/install-linux.md` tells the user of the app to replace or take out every example, which covers the new object. Its table of secrets gets the mail password
  together with the service of the alert command, because nothing reads it before that. [U]

Decided in the tests phase:
- Only ASCII letters may be upper case after the `@` of `from`. The property tests therefore also try U+212A, which becomes a `k` in lower case;
  the SPEC allows only ASCII letters there, but no example in MS7 shows this case. [U]

Decided in the plan phase:
- The mail host name gets a check of its own in `schema.ts`. The check for `planner_web.allowed_hosts` is not reused or changed, because it
  allows one label, a port and an IPv4 address. [U]
- The rule "a secret of its own" is a check in `rules.ts`, beside the one for the backup key, so it also runs when other fields have problems. [U]
