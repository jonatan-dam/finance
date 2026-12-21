// The client with the real library (SPEC.md § The client › Library calls, "The client"; ADR 0016, ADR 0017).
// What the library's program may read comes from the location of this file, never from config or `repoDir`, so
// the config can never widen it.
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { type ActualClientOptions, createLibraryClient } from "./library-client.js";
import { type LibraryProgram, libraryStarter } from "./library-process.js";
import type { ActualClient } from "./types.js";

/** The program that loads `@actual-app/api`, and the two directories it may read: absolute and normalised. */
export function actualLibraryProgram(): LibraryProgram {
  const dir = dirname(fileURLToPath(import.meta.url));
  return {
    entry: join(dir, "library-main.ts"),
    readable: [dir, join(dir, "..", "..", "node_modules")],
  };
}

/** A client for one run. Nothing is started before `open`. Throws RangeError for a wrong time limit. */
export function createActualClient(options: ActualClientOptions): ActualClient {
  return createLibraryClient(options, libraryStarter(actualLibraryProgram()));
}
