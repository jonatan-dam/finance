// The program in the library's process (SPEC.md § The client › Library calls, "The program"; ADR 0017). It replaces
// the global `fetch` first, and only then loads `@actual-app/api`. It writes no output and exports nothing.
import { registerHooks } from "node:module";

const JS = ".js";
const TS = ".ts";

// Node.js runs the module's `.ts` files as they are, so a relative `.js` specifier is retried with `.ts`.
registerHooks({
  resolve(specifier, context, nextResolve) {
    try {
      return nextResolve(specifier, context);
    } catch (e) {
      if (specifier.startsWith(".") && specifier.endsWith(JS)) {
        return nextResolve(specifier.slice(0, -JS.length) + TS, context);
      }
      throw e;
    }
  },
});

const { guardFetch } = await import("./library-fetch.js");
const { libraryCalls } = await import("./library-calls.js");
const { serveLibrary } = await import("./library-serve.js");
type LoadedLibrary = import("./library-calls.js").LoadedLibrary;
type ActualLibrary = import("./library-calls.js").ActualLibrary;

serveLibrary(
  libraryCalls(async (start): Promise<LoadedLibrary> => {
    const guarded = guardFetch(start.serverUrl, globalThis.fetch.bind(globalThis));
    globalThis.fetch = guarded.fetch;
    // Only now, with every request going through the guard.
    const imported: unknown = await import("@actual-app/api");
    const exported = imported as { readonly init?: unknown; readonly default?: unknown };
    const library: unknown = typeof exported.init === "function" ? exported : exported.default;
    return { library: library as ActualLibrary, refused: () => guarded.refused() };
  }),
);
