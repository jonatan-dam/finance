// T162 config, the types and freezing of criterion MS12 (src/config/SPEC.md § Acceptance criteria › Alert
// mail server): MailServerConfig is exported from src/config/index.ts with exactly the SPEC shape,
// AlertsConfig has the new optional readonly field, and in a loaded config the object is frozen.
// The type assertions are compiled at test time against the project's tsconfig, so a type that differs
// from the SPEC fails this test.
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { validConfig, valueOf } from "../../tests/helpers/config.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { setAt } from "../../tests/helpers/json.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { typeErrors } from "../../tests/helpers/type-check.js";
import { parseConfig } from "./index.js";

const VIRTUAL_FILE = "src/config/ms12-type-check.virtual.ts";

/** Compiles one check; only the types it needs are imported, so each check fails for its own reason. */
const errorsOf = (typeNames: string, check: string) =>
  typeErrors(
    VIRTUAL_FILE,
    `import type { ${typeNames} } from "./index.js";
type Equal<A, B> = (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2 ? true : false;
${check}
export {};`,
  );

describe("MS12: the T162 types are exactly those of the SPEC", () => {
  it("MailServerConfig is exported from src/config/index.ts and has exactly the five required readonly fields", () => {
    expect(
      errorsOf(
        "MailServerConfig, SecretRef",
        `const a: Equal<MailServerConfig, {
  readonly host: string;
  readonly port: number;
  readonly user: string;
  readonly from: string;
  readonly password_ref: SecretRef;
}> = true;`,
      ),
    ).toEqual([]);
  }, 60_000);

  // With exactOptionalPropertyTypes, Pick keeps "readonly" and "?", so Equal sees both.
  it("AlertsConfig has readonly mail_server?: MailServerConfig", () => {
    expect(
      errorsOf(
        "AlertsConfig, MailServerConfig",
        `const b: Equal<Pick<AlertsConfig, "mail_server">, { readonly mail_server?: MailServerConfig }> = true;`,
      ),
    ).toEqual([]);
  }, 60_000);
});

describe("MS12: freezing", () => {
  it("in a loaded config with V, the returned alerts.mail_server is frozen", () => {
    const input = setAt(validConfig(), "alerts.mail_server", {
      host: "mail.example.com",
      port: 465,
      user: "app-user",
      from: "finance@example.com",
      password_ref: "secret:mail-password",
    });
    const { mail_server } = valueOf(parseConfig(input, "/synthetic/instance.json")).alerts;
    expect(mail_server).toBeDefined();
    expect(Object.isFrozen(mail_server)).toBe(true);
  });
});
