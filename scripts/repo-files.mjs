// Shared helper: the files git would publish (tracked + untracked-not-ignored), regular files only.
// The dev sandbox mounts /dev/null over some paths; lstat filters those out.
import { execFileSync } from "node:child_process";
import { lstatSync } from "node:fs";

export function repoFiles(cwd = process.cwd()) {
  const run = (args) =>
    execFileSync("git", args, { cwd, encoding: "utf8" }).split("\0").filter(Boolean);
  const all = [
    ...new Set([
      ...run(["ls-files", "-z"]),
      ...run(["ls-files", "-z", "-o", "--exclude-standard"]),
    ]),
  ];
  return all.filter((p) => {
    try {
      return lstatSync(`${cwd}/${p}`).isFile();
    } catch {
      return false; // deleted in the working tree
    }
  });
}
