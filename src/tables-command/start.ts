// Steps 1 to 6 of SPEC.md § Order of a command: everything that can refuse the command before a request or a write.
import { configPathFromEnv, formatConfigIssues, loadConfig } from "../config/index.js";
import type { MoneyResult } from "../core/index.js";
import { loadFacts, type PinnedTables, pinnedTables } from "../facts/index.js";
import {
  IN_REPOSITORY,
  NO_ARGUMENTS,
  NO_DIRECTORY,
  NO_FACTS,
  noPinnedValuesLine,
} from "./output.js";
import { isInside } from "./repository.js";
import type { TablesCommandIo } from "./types.js";

/** What to download, and the directory for it as it is in the config. */
export type Start = { readonly dir: string; readonly source: PinnedTables };

/** A refusal is the lines of its message, without the prefix. */
type Refusal = { readonly ok: false; readonly error: readonly string[] };

const refuse = (...lines: readonly string[]): Refusal => ({ ok: false, error: lines });

/** The first failure in the order of the SPEC is the one that is reported. */
export function prepareDownload({
  args,
  env,
  repoDir,
  factsPath,
}: Pick<TablesCommandIo, "args" | "env" | "repoDir" | "factsPath">): MoneyResult<
  Start,
  readonly string[]
> {
  // No message repeats an argument: it could be a pasted secret.
  if (args.length > 0) return refuse(NO_ARGUMENTS);

  const path = configPathFromEnv(env);
  const loaded = path.ok ? loadConfig(path.value) : path;
  if (!loaded.ok) return refuse(...formatConfigIssues(loaded.error).split("\n"));
  const { store, tax } = loaded.value;

  const dir = store.tables_dir;
  if (dir === undefined) return refuse(NO_DIRECTORY);
  if (isInside(dir, repoDir)) return refuse(IN_REPOSITORY);

  // The issues hold the path of the facts file, so none of them goes on.
  const facts = loadFacts(factsPath);
  if (!facts.ok) return refuse(NO_FACTS);
  const pinned = pinnedTables(facts.value, tax.income_year);
  if (!pinned.ok) return refuse(noPinnedValuesLine(pinned.error, tax.income_year));
  return { ok: true, value: { dir, source: pinned.value } };
}
