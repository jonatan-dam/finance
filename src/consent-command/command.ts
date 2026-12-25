// `runConsentCommand` (SPEC.md § Consent command, T074): the start, then `give`. Never rejects. Everything from the
// process is injected; the module reaches the disk only through config, facts, secret-refs and store.
import type { CommandRun } from "./bank-run.js";
import { give } from "./give.js";
import { ERR_PREFIX, safeWriter, UNEXPECTED } from "./output.js";
import { closeQuietly, start } from "./start.js";
import type { ConsentCommandIo } from "./types.js";

/** Gives, renews, shows or revokes a consent; resolves with the exit code. Never rejects. */
export async function runConsentCommand(io: ConsentCommandIo): Promise<0 | 1 | 2> {
  const out = safeWriter((line) => {
    io.out(line);
  });
  const err = safeWriter((line) => {
    io.err(line);
  }, ERR_PREFIX);
  const command: CommandRun = { io, out, err, begun: false };
  try {
    const ready = await start(io);
    if (!ready.ok) {
      for (const line of ready.error) err(line);
      return 1;
    }
    try {
      return await give(command, ready.value);
    } finally {
      closeQuietly(ready.value.store);
    }
  } catch {
    // `give` handles its own exceptions, so nothing was requested or changed yet.
    err(UNEXPECTED);
    return 1;
  }
}
