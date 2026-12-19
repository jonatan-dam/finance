// T052 Work folder: the synthetic examples Z1 to Z8 (src/actual-sync/SPEC.md § Synthetic examples, Work
// folder examples; acceptance criterion K14). Directories, calls and results are in
// fixtures/actual-sync/work-folder-examples.json.
import { chmodSync, mkdirSync, rmdirSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { readJson } from "../../tests/helpers/json.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  installCleanup,
  LOCK,
  makePlace,
  openAt,
  optionsOf,
  put,
  tree,
} from "../../tests/helpers/work-folder.js";
import { openWorkFolder, type WorkFolder } from "./index.js";

/** Path → the mode of a directory, or the mode and the text of a file. Parents come before their content. */
type Listing = Readonly<Record<string, string | readonly [mode: string, text: string]>>;

type Example = {
  readonly id: string;
  readonly title: string;
  readonly before: Listing | null;
  readonly first?: Readonly<Record<string, string>>;
  readonly call: "open" | "remove";
  readonly result: string;
  readonly after: Listing | null;
};

const { examples: EXAMPLES } = readJson(
  "fixtures/actual-sync/work-folder-examples.json",
) as unknown as { readonly examples: readonly Example[] };

if (EXAMPLES.length !== 8) throw new Error("the fixture must hold Z1 to Z8");

installCleanup();

/** Makes `dir` as listed. Modes are set last, so that a directory without write access can be filled. */
function make(dir: string, listing: Listing): void {
  const modes: [string, string][] = [];
  for (const [name, entry] of Object.entries(listing)) {
    const path = join(dir, name);
    if (typeof entry === "string") mkdirSync(path, { recursive: true });
    else writeFileSync(path, entry[1]);
    modes.push([path, typeof entry === "string" ? entry : entry[0]]);
  }
  for (const [path, mode] of modes) chmodSync(path, Number.parseInt(mode, 8));
}

/** The listing as `tree` describes a directory, with the name of the new folder for "N". */
function described(listing: Listing, newFolder: string | undefined): Record<string, string> {
  return Object.fromEntries(
    Object.entries(listing).map(([name, entry]) => {
      const path = name === "N" && newFolder !== undefined ? newFolder : name;
      if (typeof entry === "string") return [path, `directory ${entry}`];
      const [mode, text] = entry;
      if (path === LOCK) return [path, `lock file ${mode}, ${String(text.length)} bytes`];
      return [path, `file ${mode}: ${text}`];
    }),
  );
}

describe("K14 the Work folder examples of the SPEC", () => {
  it.each(EXAMPLES)("$id $title", ({ before, first, call, result, after }) => {
    const place = makePlace();
    if (before) make(place.workDir, before);
    else rmdirSync(place.workDir);

    let folder: WorkFolder | null = null;
    if (first) {
      folder = openAt(place);
      put(folder.path, first);
    }
    let got: string;
    if (call === "remove") {
      if (!folder) throw new Error("fixture: remove needs a folder opened first");
      const removed = folder.remove();
      got = removed.ok ? "ok" : removed.error;
    } else {
      const reply = openWorkFolder(optionsOf(place));
      if (reply.ok) folder = reply.value;
      got = reply.ok ? "ok" : reply.error;
    }
    expect(got).toBe(result);
    const newFolder = folder ? basename(folder.path) : undefined;
    expect(tree(place.workDir)).toEqual(after ? described(after, newFolder) : {});
  });
});
