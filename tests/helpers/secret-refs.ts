// Helpers for the src/secret-refs tests (T032). Test code only. Every secret is invented, and every
// directory is a new temporary one.
import { chmodSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { expect } from "vitest";
// eslint-disable-next-line no-restricted-imports -- test helpers use the public API of src/core
import type { MoneyResult } from "../../src/core/index.js";
// eslint-disable-next-line no-restricted-imports -- test helpers use the public API of src/secret-refs
import {
  formatSecretError,
  openSecrets,
  type SecretError,
  type Secrets,
  type SecretsDirError,
} from "../../src/secret-refs/index.js";
import { tempDir, writeWithMode } from "./files.js";

/** Distinctive texts; none may appear in an error or a message. */
export const MARKERS = {
  /** In the name of every directory. */
  path: "pathmarker-q7x",
  /** In values and in files. */
  value: "valuemarker-Zq9w",
  /** In invalid references. */
  ref: "REFMARKER-Kx3",
} as const;

export const envFor = (dir: string | undefined): Record<string, string | undefined> => ({
  FINANCE_SECRETS_DIR: dir,
});

/** Two new directories next to each other, both with mode 0700: one for secrets, one that stands for the repository. */
export function places(): { base: string; secrets: string; repo: string } {
  const base = tempDir(`${MARKERS.path}-`);
  const [secrets, repo] = [join(base, "secrets-dir"), join(base, "repo")];
  for (const dir of [secrets, repo]) {
    mkdirSync(dir);
    chmodSync(dir, 0o700);
  }
  return { base, secrets, repo };
}

export function valueOf<T>(result: MoneyResult<T, SecretsDirError | SecretError>): T {
  if (!result.ok) throw new Error(`expected a value, got the error ${result.error.kind}`);
  return result.value;
}

/** The result is exactly this error, with no other field, and neither it nor its message has a marker. */
export function expectError(
  result: MoneyResult<unknown, SecretsDirError | SecretError>,
  error: SecretsDirError | SecretError,
): void {
  expect(result).toStrictEqual({ ok: false, error });
  for (const marker of Object.values(MARKERS)) {
    expect(JSON.stringify(result)).not.toContain(marker);
    expect(formatSecretError(error)).not.toContain(marker);
  }
}

/** Opened secrets on a new directory with these files (name → content, mode 0600). */
export function secretsWith(files: Readonly<Record<string, string | Uint8Array>> = {}): {
  readonly secrets: Secrets;
  readonly dir: string;
  readonly put: (name: string, content: string | Uint8Array, mode?: number) => string;
} {
  const { secrets: dir, repo } = places();
  const put = (name: string, content: string | Uint8Array, mode?: number): string =>
    writeWithMode(join(dir, name), content, mode);
  for (const [name, content] of Object.entries(files)) put(name, content);
  return { secrets: valueOf(openSecrets(envFor(dir), repo)), dir, put };
}
