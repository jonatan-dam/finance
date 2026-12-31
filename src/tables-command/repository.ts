// The comparison of two directories as text (SPEC.md § Directory in the repository). It does not look at the disk, so a
// symbolic link is not followed.

/** Only `/` separates, as in the config. Empty segments and `.` do not count. */
const segmentsOf = (path: string): readonly string[] =>
  path.split("/").filter((segment) => segment !== "" && segment !== ".");

/** Whether `path` is the directory `dir` or lies anywhere below it. Both are absolute, without a `..` segment. Pure. */
export function isInside(path: string, dir: string): boolean {
  const segments = segmentsOf(path);
  return segmentsOf(dir).every((segment, i) => segment === segments[i]);
}
