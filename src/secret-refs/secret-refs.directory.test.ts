// T032 secret-refs: opening the secrets directory (src/secret-refs/SPEC.md § Rules, Directory; criteria
// SR2 and SR13, examples S9 and S10). Directories are new temporary ones; `R` of the SPEC is `repo`.
import { chmodSync, mkdirSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { removeTempDirs } from "../../tests/helpers/files.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { RUNS_AS_ROOT } from "../../tests/helpers/json.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { envFor, expectError, MARKERS, places } from "../../tests/helpers/secret-refs.js";
import { openSecrets } from "./index.js";

afterEach(removeTempDirs);

/** A new directory at `path` with exactly this mode. */
function directory(path: string, mode = 0o700): string {
  mkdirSync(path, { recursive: true });
  chmodSync(path, mode);
  return path;
}

describe("SR2 the variable", () => {
  it("example S9: unset gives not-configured", () => {
    const { repo } = places();
    expectError(openSecrets({}, repo), { kind: "not-configured" });
    expectError(openSecrets(envFor(undefined), repo), { kind: "not-configured" });
  });

  it("empty gives not-configured", () => {
    expectError(openSecrets(envFor(""), places().repo), { kind: "not-configured" });
  });

  it("only FINANCE_SECRETS_DIR counts", () => {
    const { secrets, repo } = places();
    const env = { finance_secrets_dir: secrets, SECRETS_DIR: secrets, FINANCE_CONFIG: secrets };
    expectError(openSecrets(env, repo), { kind: "not-configured" });
  });

  it("a relative path and a path with a .. segment give dir-invalid", () => {
    const { secrets, repo } = places();
    for (const dir of [
      MARKERS.path,
      `./${MARKERS.path}`,
      "~/secrets",
      `${secrets}/../secrets-dir`,
      `${secrets}/..`,
    ])
      expectError(openSecrets(envFor(dir), repo), { kind: "dir-invalid" });
  });
});

describe("SR2 the directory", () => {
  it("a missing directory gives dir-not-found, and is not created", () => {
    const { base, repo } = places();
    const env = envFor(join(base, "missing"));
    expectError(openSecrets(env, repo), { kind: "dir-not-found" });
    expectError(openSecrets(env, repo), { kind: "dir-not-found" });
  });

  it("a regular file gives dir-unreadable", () => {
    const { base, repo } = places();
    const file = join(base, "file");
    writeFileSync(file, MARKERS.value);
    expectError(openSecrets(envFor(file), repo), { kind: "dir-unreadable" });
  });

  it.skipIf(RUNS_AS_ROOT)("a directory that cannot be inspected gives dir-unreadable", () => {
    const { base, repo } = places();
    const closed = directory(join(base, "closed"));
    const dir = directory(join(closed, "secrets"));
    chmodSync(closed, 0o000);
    expectError(openSecrets(envFor(dir), repo), { kind: "dir-unreadable" });
  });

  it("modes 0770 and 0702, and any other write access for others, give dir-permissions", () => {
    const { secrets, repo } = places();
    for (const mode of [0o770, 0o702, 0o720, 0o777, 0o1777]) {
      chmodSync(secrets, mode);
      expectError(openSecrets(envFor(secrets), repo), { kind: "dir-permissions" });
    }
  });

  it("modes 0700, 0750 and 0755 pass", () => {
    const { secrets, repo } = places();
    for (const mode of [0o700, 0o750, 0o755]) {
      chmodSync(secrets, mode);
      expect(openSecrets(envFor(secrets), repo).ok, mode.toString(8)).toBe(true);
    }
  });

  it("a symbolic link to a directory is followed, and the directory's own mode counts", () => {
    const { base, secrets, repo } = places();
    const link = join(base, "link");
    symlinkSync(secrets, link);
    expect(openSecrets(envFor(link), repo).ok).toBe(true);
    chmodSync(secrets, 0o770);
    expectError(openSecrets(envFor(link), repo), { kind: "dir-permissions" });
  });
});

describe("SR13 a directory inside the repository is refused", () => {
  const REFUSED = { kind: "dir-in-repository" } as const;

  it("example S10: the repository itself and directories at any depth below it", () => {
    const { repo } = places();
    directory(join(repo, "keys"));
    directory(join(repo, "a", "b"));
    for (const dir of [repo, `${repo}/`, join(repo, "keys"), join(repo, "a", "b")])
      expectError(openSecrets(envFor(dir), repo), REFUSED);
  });

  it("a symbolic link outside the repository that leads into it", () => {
    const { base, repo } = places();
    directory(join(repo, "keys"));
    symlinkSync(join(repo, "keys"), join(base, "link"));
    expectError(openSecrets(envFor(join(base, "link")), repo), REFUSED);
  });

  it("the same holds when repoDir is a symbolic link to the repository", () => {
    const { base, repo } = places();
    directory(join(repo, "keys"));
    directory(join(repo, "a", "b"));
    const repoLink = join(base, "repo-link");
    symlinkSync(repo, repoLink);
    symlinkSync(join(repo, "keys"), join(base, "link"));
    for (const dir of [
      repo,
      repoLink,
      join(repo, "keys"),
      join(repoLink, "keys"),
      join(repo, "a", "b"),
      join(base, "link"),
    ])
      expectError(openSecrets(envFor(dir), repoLink), REFUSED);
  });

  it("a sibling whose name starts with the repository's name passes, and so does the parent", () => {
    const { base, repo } = places();
    const sibling = directory(`${repo}-keys`);
    expect(openSecrets(envFor(sibling), repo).ok).toBe(true);
    expect(openSecrets(envFor(base), repo).ok).toBe(true);
  });

  it("a repoDir that does not exist gives dir-unreadable", () => {
    const { base, secrets } = places();
    expectError(openSecrets(envFor(secrets), join(base, "no-repo")), { kind: "dir-unreadable" });
  });

  it("the checks run in the SPEC's order", () => {
    const { repo } = places();
    // Both in the repository and open to others: rule 4 comes before rule 5.
    expectError(openSecrets(envFor(directory(join(repo, "open"), 0o777)), repo), REFUSED);
    // Missing, or a file, in the repository: rule 3 comes before rule 4.
    expectError(openSecrets(envFor(join(repo, "missing")), repo), { kind: "dir-not-found" });
    writeFileSync(join(repo, "file"), "synthetic");
    expectError(openSecrets(envFor(join(repo, "file")), repo), { kind: "dir-unreadable" });
  });
});
