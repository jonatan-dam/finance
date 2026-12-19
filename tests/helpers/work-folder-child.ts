// A second process for the work folder tests (src/actual-sync/work-folder.*.test.ts, T052). Started by
// `startProcess` in work-folder.ts, it does what the test asks in messages and answers each with one message.
// Test code only. It prints nothing itself, so that anything on its output comes from the app.
//
// Runs on Node's native type stripping. Imports in src use `.js` specifiers, so a resolve hook retries a
// failed relative one with `.ts`, as src/planner-web/main.ts does.
import { registerHooks } from "node:module";
// eslint-disable-next-line no-restricted-imports -- test helpers use the public API of src/actual-sync
import type {
  WorkFolder,
  WorkFolderOptions,
  WorkFolderResult,
} from "../../src/actual-sync/index.js";

export type Request =
  /** Opens a folder, at the given time (ms since 1970) if there is one. */
  | { readonly do: "open"; readonly options: WorkFolderOptions; readonly at?: number }
  /** Opens a folder and keeps nothing but its path: no reference to the `WorkFolder`. */
  | { readonly do: "open-and-forget"; readonly options: WorkFolderOptions }
  /** Forces garbage collection, several times with a pause between. */
  | { readonly do: "collect-garbage" }
  /** Calls `remove` of the folder with this path. */
  | { readonly do: "remove"; readonly path: string }
  /** Calls `remove` of the folder with this path in an `exit` handler. */
  | { readonly do: "remove-at-exit"; readonly path: string }
  | { readonly do: "exit" };

export type Reply =
  | { readonly ok: true; readonly path?: string }
  | { readonly ok: false; readonly error: string }
  | { readonly threw: string };

const JS = ".js";

registerHooks({
  resolve(specifier, context, nextResolve) {
    try {
      return nextResolve(specifier, context);
    } catch (e) {
      if (specifier.startsWith(".") && specifier.endsWith(JS))
        return nextResolve(`${specifier.slice(0, -JS.length)}.ts`, context);
      throw e;
    }
  },
});

const { openWorkFolder } = await import("../../src/actual-sync/index.js");

const folders = new Map<string, WorkFolder>();

/** The result as a message; a failure is sent exactly as the app returned it. */
const openReply = (result: WorkFolderResult<WorkFolder>): Reply =>
  result.ok ? { ok: true, path: result.value.path } : result;

function folderAt(path: string): WorkFolder {
  const folder = folders.get(path);
  if (!folder) throw new Error("test helper: this process has no such folder");
  return folder;
}

async function collectGarbage(): Promise<void> {
  if (!globalThis.gc) throw new Error("test helper: started without --expose-gc");
  for (let i = 0; i < 5; i += 1) {
    globalThis.gc();
    await new Promise((resolve) => setImmediate(resolve));
  }
}

async function answer(request: Request): Promise<Reply> {
  switch (request.do) {
    case "open": {
      while (request.at !== undefined && Date.now() < request.at);
      const result = openWorkFolder(request.options);
      if (result.ok) folders.set(result.value.path, result.value);
      return openReply(result);
    }
    case "open-and-forget":
      return openReply(openWorkFolder(request.options));
    case "collect-garbage":
      await collectGarbage();
      return { ok: true };
    case "remove": {
      const result = folderAt(request.path).remove();
      return result.ok ? { ok: true } : result;
    }
    case "remove-at-exit": {
      const folder = folderAt(request.path);
      process.on("exit", () => {
        folder.remove();
      });
      return { ok: true };
    }
    case "exit":
      process.exit(0);
  }
}

process.on("message", (request: Request) => {
  answer(request)
    .catch((e: unknown): Reply => ({ threw: String(e) }))
    .then((reply) => process.send?.(reply))
    .catch(() => process.exit(1));
});
process.send?.({ ok: true } satisfies Reply);
