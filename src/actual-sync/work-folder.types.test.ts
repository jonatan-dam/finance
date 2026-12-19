// T052 Work folder: the types and the signature of src/actual-sync/SPEC.md § The client › Work folder
// (acceptance criterion K1). The checks are made by the type checker (`pnpm typecheck`), so they pass against
// the interface stubs too and guard the implementation. Which names are exported is checked in
// push.boundaries.test.ts.
import { describe, expect, it } from "vitest";
import type {
  openWorkFolder,
  WorkFolder,
  WorkFolderError,
  WorkFolderOptions,
  WorkFolderResult,
} from "./index.js";

// True only for identical types, readonly and optional modifiers included.
type Equal<A, B> =
  // eslint-disable-next-line @typescript-eslint/no-unnecessary-type-parameters -- T defers the comparison
  (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2 ? true : false;

describe("K1 the work folder types are exactly those of the SPEC (checked by the type checker)", () => {
  it("WorkFolderError and WorkFolderResult", () => {
    const error: Equal<WorkFolderError, "work-folder" | "busy" | "cleanup-failed"> = true;
    const result: Equal<
      WorkFolderResult<number>,
      | { readonly ok: true; readonly value: number }
      | { readonly ok: false; readonly error: WorkFolderError }
    > = true;
    expect([error, result]).toEqual([true, true]);
  });

  it("WorkFolderOptions and WorkFolder", () => {
    const options: Equal<
      WorkFolderOptions,
      { readonly workDir: string; readonly repoDir: string }
    > = true;
    const folder: Equal<WorkFolder, { readonly path: string; remove(): WorkFolderResult<null> }> =
      true;
    expect([options, folder]).toEqual([true, true]);
  });

  it("openWorkFolder", () => {
    const open: Equal<
      typeof openWorkFolder,
      (options: WorkFolderOptions) => WorkFolderResult<WorkFolder>
    > = true;
    expect(open).toBe(true);
  });
});
