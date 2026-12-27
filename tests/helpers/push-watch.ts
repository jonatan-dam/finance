// Helper for the push command's tests that look at how the import data is read (T114; src/push-command/SPEC.md § Balance
// in Actual, BA8 and BA9). Test code only. A test file replaces `openStore` by `watched(openStore)` with `vi.mock`; the
// store is the real one, and each call of its import data is noted as "<method> <account id>".
// eslint-disable-next-line no-restricted-imports -- test helpers use the public API of src/store
import type { ImportRepository, openStore, Store } from "../../src/store/index.js";

/** The calls so far, from any store that was opened. A test empties it before the command starts. */
export const notes: string[] = [];

type Method = (...args: readonly unknown[]) => unknown;

/** `target` with every method replaced by what `wrap` makes of it. */
const wrapped = <T extends object>(target: T, wrap: (name: string, method: Method) => Method): T =>
  new Proxy(target, {
    get(of, name) {
      const value: unknown = Reflect.get(of, name, of);
      return typeof value === "function" && typeof name === "string"
        ? wrap(name, value.bind(of) as Method)
        : value;
    },
  });

export const watched =
  (open: typeof openStore): typeof openStore =>
  async (options) => {
    const opened = await open(options);
    if (!opened.ok) return opened;
    const store = opened.value;
    const imports: ImportRepository = wrapped(store.imports, (name, method) => (...args) => {
      notes.push(`${name} ${String(args[0])}`);
      return method(...args);
    });
    const value: Store = new Proxy(store, {
      get(of, name) {
        if (name === "imports") return imports;
        const own: unknown = Reflect.get(of, name, of);
        return typeof own === "function" ? (own.bind(of) as unknown) : own;
      },
    });
    return { ...opened, value };
  };
