// An app process of its own for the tests of the library process (src/actual-sync/library.*.test.ts, T054):
// one client with a stand-in, which makes the calls that the test asks for. Test code only. `startApp` in
// library.ts starts it. It prints nothing itself, so that anything on its output comes from the app's code
// or from the stand-in.
import type {
  ActualClientOptions,
  CreateLibraryClient,
  LibraryProgram,
  LibraryStarter,
} from "./library-types.js";
// eslint-disable-next-line no-restricted-imports -- test helpers use the public API of src/actual-sync
import type { ActualClient } from "../../src/actual-sync/index.js";

/** A request has a number from 1, and its reply the same; several can be in progress. */
export type AppRequest = {
  readonly id: number;
  /**
   * Calls the client and answers with the result. "leave" answers and then closes the channel to the test: from
   * then on only the client could keep the process alive.
   */
  readonly call: keyof ActualClient | "leave";
  readonly args: readonly unknown[];
};

/** The reply with id 0 says that the app is ready. */
export type AppReply = { readonly id: number } & (
  | { readonly result: unknown }
  | { readonly threw: string }
);

export function runApp(
  config: { readonly options: ActualClientOptions; readonly program: LibraryProgram },
  createLibraryClient: CreateLibraryClient,
  libraryStarter: LibraryStarter,
): void {
  const client = createLibraryClient(config.options, libraryStarter(config.program));
  const reply = (message: AppReply, then?: () => void) =>
    process.send?.(message, undefined, undefined, then);

  process.on("message", ({ id, call, args }: AppRequest) => {
    if (call === "leave") {
      reply({ id, result: null }, () => {
        process.disconnect?.();
      });
      return;
    }
    const methods = client as unknown as Record<string, (...args: unknown[]) => Promise<unknown>>;
    methods[call]?.(...args).then(
      (result) => reply({ id, result }),
      (e: unknown) => reply({ id, threw: String(e) }),
    );
  });
  reply({ id: 0, result: null });
}
