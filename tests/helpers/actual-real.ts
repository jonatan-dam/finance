// Shared helpers for the tests of the client with the real library (src/actual-sync/create-client.*.test.ts,
// T058): the app's `actualLibraryProgram`, small servers on localhost that speak a little of the Actual server's
// protocol, test programs that make invented budgets with the library, and a zip writer with node:zlib only.
// Test code only; all data is invented, and nothing here uses the internet, a real key or Actual's server package.
import type { LibraryProgram } from "./library-types.js";

// The file is not part of the module's public API, and does not exist before the implementation.
// `import.meta.glob` is declared in library.ts.
const APP_FILES = import.meta.glob(["../../src/actual-sync/create-client.ts"]);
const createClientFile = ((await APP_FILES["../../src/actual-sync/create-client.ts"]?.()) ??
  {}) as Record<string, unknown>;

/** The app's `actualLibraryProgram` from create-client.ts. */
export function actualLibraryProgram(): LibraryProgram {
  const found = createClientFile["actualLibraryProgram"];
  if (typeof found !== "function")
    throw new Error("src/actual-sync has no actualLibraryProgram yet");
  return (found as () => LibraryProgram)();
}
