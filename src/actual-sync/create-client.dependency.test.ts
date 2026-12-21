// T058 Library calls: the dependency on the library and the supply-chain settings (src/actual-sync/SPEC.md § The
// client › Library calls, "The dependency"; acceptance criterion B15).
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { repoPath } from "../../tests/helpers/json.js";

type PackageJson = {
  readonly dependencies?: Readonly<Record<string, string>>;
  readonly devDependencies?: Readonly<Record<string, string>>;
};

const packageJson = () => JSON.parse(readFileSync(repoPath("package.json"), "utf8")) as PackageJson;

/** The value of a top-level `key: value` line in pnpm-workspace.yaml, as written; undefined when there is none. */
function workspaceSetting(key: string): string | undefined {
  const text = readFileSync(repoPath("pnpm-workspace.yaml"), "utf8");
  const line = text.split("\n").find((l) => l.startsWith(`${key}:`));
  return line
    ?.slice(key.length + 1)
    .replace(/\s+#.*$/, "")
    .trim();
}

describe("B15 package.json has @actual-app/api at exactly 26.12.0 and no other new dependency", () => {
  it("dependencies are exactly @actual-app/api 26.12.0 and zod, as before", () => {
    expect(packageJson().dependencies).toStrictEqual({
      "@actual-app/api": "26.12.0",
      zod: "4.6.7",
    });
  });

  it("devDependencies hold no new package", () => {
    expect(Object.keys(packageJson().devDependencies ?? {}).sort()).toEqual([
      "@biomejs/biome",
      "@types/node",
      "eslint",
      "fast-check",
      "typescript",
      "typescript-eslint",
      "vitest",
    ]);
  });
});

describe("B15 pnpm-workspace.yaml keeps its supply-chain settings", () => {
  it("minimumReleaseAge is at least 10080 minutes, and minimumReleaseAgeStrict is true", () => {
    expect(Number(workspaceSetting("minimumReleaseAge"))).toBeGreaterThanOrEqual(10_080);
    expect(workspaceSetting("minimumReleaseAgeStrict")).toBe("true");
  });

  it("strictDepBuilds is true and allowBuilds is {}", () => {
    expect(workspaceSetting("strictDepBuilds")).toBe("true");
    expect(workspaceSetting("allowBuilds")).toBe("{}");
  });
});
