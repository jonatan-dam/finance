// T032 secret-refs: messages (src/secret-refs/SPEC.md § Rules, Messages; criterion SR10). That no error
// object holds a value, a path or an invalid reference is also checked by `expectError` in every other
// test of this module.
import { mkdirSync, symlinkSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { removeTempDirs } from "../../tests/helpers/files.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { envFor, MARKERS, places, secretsWith } from "../../tests/helpers/secret-refs.js";
import { formatSecretError, openSecrets, type SecretError, type SecretsDirError } from "./index.js";

afterEach(removeTempDirs);

// The records make the type checker confirm that every kind is here.
const DIR_KINDS = Object.keys({
  "not-configured": true,
  "dir-invalid": true,
  "dir-not-found": true,
  "dir-unreadable": true,
  "dir-in-repository": true,
  "dir-permissions": true,
} satisfies Record<SecretsDirError["kind"], true>) as SecretsDirError["kind"][];

type NamedKind = Exclude<SecretError["kind"], "invalid-ref">;
const NAMED_KINDS = Object.keys({
  missing: true,
  unreadable: true,
  permissions: true,
  "too-large": true,
  "invalid-text": true,
  empty: true,
  "invalid-path": true,
  "invalid-key": true,
} satisfies Record<NamedKind, true>) as NamedKind[];

describe("SR10 one fixed line for every kind", () => {
  it.each(DIR_KINDS)("%s: secrets directory: <rule>", (kind) => {
    expect(formatSecretError({ kind })).toMatch(/^secrets directory: \S[^\r\n]*$/);
  });

  it.each(NAMED_KINDS)('%s: secret "<name>": <rule>', (kind) => {
    expect(formatSecretError({ kind, name: "store-key" })).toMatch(
      /^secret "store-key": \S[^\r\n]*$/,
    );
  });

  it("the two lines that the SPEC gives in full", () => {
    expect(formatSecretError({ kind: "not-configured" })).toBe(
      "secrets directory: FINANCE_SECRETS_DIR is not set",
    );
    expect(formatSecretError({ kind: "invalid-ref" })).toBe("invalid secret reference");
  });

  it("every kind names another rule, and the rule does not depend on the name", () => {
    const rule = (kind: NamedKind, name: string): string =>
      formatSecretError({ kind, name }).replace(`secret "${name}": `, "");
    const rules = [
      ...DIR_KINDS.map((kind) => formatSecretError({ kind })),
      ...NAMED_KINDS.map((kind) => rule(kind, "a")),
    ];
    expect(new Set(rules).size).toBe(DIR_KINDS.length + NAMED_KINDS.length);
    for (const kind of NAMED_KINDS) expect(rule(kind, "another-name")).toBe(rule(kind, "a"));
  });
});

describe("SR10 no value, path or invalid reference in an error or its message", () => {
  /** The error and its message, as one text. */
  const shown = (
    result: { ok: true } | { ok: false; error: SecretsDirError | SecretError },
  ): string => {
    if (result.ok) throw new Error("expected an error");
    return `${JSON.stringify(result.error)}\n${formatSecretError(result.error)}`;
  };
  const expectNoMarker = (text: string): void => {
    for (const marker of Object.values(MARKERS)) expect(text).not.toContain(marker);
  };

  it("for every way in which a secret can be bad", () => {
    const { value } = MARKERS;
    const { secrets, dir, put } = secretsWith({
      relative: value,
      "short-key": value,
      encoding: Buffer.concat([Buffer.from(value), Buffer.from([0xff])]),
      large: value.repeat(10_000),
    });
    put("mode", value, 0o644);
    symlinkSync(join(dir, value), join(dir, "symbolic-link"));
    mkdirSync(join(dir, "directory"));
    const kinds = new Map<string, string>();
    for (const name of ["encoding", "large", "mode", "symbolic-link", "directory", "missing"]) {
      const result = secrets.text(`secret:${name}`);
      expectNoMarker(shown(result));
      if (!result.ok) kinds.set(name, result.error.kind);
    }
    expectNoMarker(shown(secrets.path("secret:relative")));
    expectNoMarker(shown(secrets.key("secret:short-key", 32)));
    for (const ref of [MARKERS.ref, `secret:${MARKERS.ref}`, `secret:../${value}`, value])
      expectNoMarker(shown(secrets.text(ref)));
    expect(Object.fromEntries(kinds)).toEqual({
      encoding: "invalid-text",
      large: "too-large",
      mode: "permissions",
      "symbolic-link": "unreadable",
      directory: "unreadable",
      missing: "missing",
    });
  });

  it("the size of a secret is in no message", () => {
    const { secrets } = secretsWith({ large: "a".repeat(98_765), "short-key": "07".repeat(21) });
    expect(shown(secrets.text("secret:large"))).not.toMatch(/98.?76[45]/);
    expect(shown(secrets.key("secret:short-key", 32))).not.toMatch(/\b(?:21|42)\b/);
  });

  it("for the directory", () => {
    const { base, secrets, repo } = places();
    mkdirSync(join(repo, "keys"));
    for (const dir of [MARKERS.path, join(base, "missing"), join(repo, "keys"), `${secrets}/..`])
      expectNoMarker(shown(openSecrets(envFor(dir), repo)));
  });
});
