// `runTablesCommand` (SPEC.md § Tables command): the refusals, the one download, the exit code, and what happens after an
// exception. Everything from the process is injected.
import { fetchWithholdingTables } from "../store/index.js";
import { FETCH_TIMEOUT_MS, MAX_REDIRECTS } from "./limits.js";
import {
  ERR_PREFIX,
  safeWriter,
  tablesErrorLine,
  tablesLine,
  UNEXPECTED,
  type WriteLine,
} from "./output.js";
import { prepareDownload } from "./start.js";
import type { TablesCommandIo } from "./types.js";

type ExitCode = 0 | 1 | 2;

/** Makes sure that the tables of `tax.income_year` are in `store.tables_dir`; resolves with the exit code. Never rejects. */
export async function runTablesCommand(io: TablesCommandIo): Promise<ExitCode> {
  const out = safeWriter((line) => {
    io.out(line);
  });
  const err = safeWriter((line) => {
    io.err(line);
  }, ERR_PREFIX);
  try {
    return await download(io, out, err);
  } catch {
    // Nothing of the exception is read.
    err(UNEXPECTED);
    return 1;
  }
}

async function download(io: TablesCommandIo, out: WriteLine, err: WriteLine): Promise<ExitCode> {
  const started = prepareDownload(io);
  if (!started.ok) {
    for (const line of started.error) err(line);
    return 1;
  }
  const { dir, source } = started.value;
  const fetched = await fetchWithholdingTables(dir, source, {
    fetch: io.fetch,
    timeoutMs: FETCH_TIMEOUT_MS,
    maxRedirects: MAX_REDIRECTS,
  });
  if (!fetched.ok) {
    err(tablesErrorLine(fetched.error, source.year));
    return 2;
  }
  out(tablesLine(fetched.value.status, source.year, source.zipBytes));
  return 0;
}
