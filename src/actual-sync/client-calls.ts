// How a run calls the client and the module's own planning (SPEC.md § Connection › Failures and › Logging
// and privacy). Both give their failures as values, so that a run always gets to `close`. The text of an
// exception is never kept, because it can hold paths, ids or budget data.
import type { ClientResult, PushLogEntry, PushRun, PushStep } from "./types.js";

/** Why a run stopped. */
export type Stopped = NonNullable<PushRun["stopped"]>;

/** The value of one step, or why the run has to stop. */
export type Attempt<T> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly stopped: Stopped };

/** Makes one client call and writes its log line. `count` gives the number for the log, from the answer. */
export type CallClient = <T>(
  step: PushStep,
  accountId: string | null,
  call: () => Promise<ClientResult<T>>,
  count: (value: T) => number | null,
) => Promise<Attempt<T>>;

/** The one place where client calls are made; every call of a run goes through the returned function. */
export function clientCaller(log: ((entry: PushLogEntry) => void) | undefined): CallClient {
  const write = (entry: PushLogEntry) => {
    try {
      log?.(entry);
    } catch {
      // A log that fails must not stop a run halfway (SPEC § Logging and privacy).
    }
  };

  return async (step, accountId, call, count) => {
    let error: Stopped["error"];
    try {
      const answer = await call();
      if (answer.ok) {
        const { value } = answer;
        const counted = count(value);
        write({ step, accountId, count: counted, error: null });
        return { ok: true, value };
      }
      error = answer.error;
    } catch {
      error = "unexpected";
    }
    write({ step, accountId, count: null, error });
    return { ok: false, stopped: { step, accountId, error } };
  };
}

/** Runs the module's own code on data from the client; an exception stops the run as `unexpected`. */
export function attempt<T>(step: PushStep, accountId: string | null, work: () => T): Attempt<T> {
  try {
    return { ok: true, value: work() };
  } catch {
    return { ok: false, stopped: { step, accountId, error: "unexpected" } };
  }
}
