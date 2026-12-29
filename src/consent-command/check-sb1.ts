// `status --check` for one SB1 bank (SPEC.md § The commands for an SB1 bank and § Details of status and revoke, T156). A
// refresh is the only way to ask this bank, so it is done also after the end that the app counts. The access token is
// not used, and nothing of the result but the stored end leaves this file.
// eslint-disable-next-line no-restricted-imports -- the adapter's public API; the pattern stops one folder too early
import { createSb1Login } from "../adapters/sb1/index.js";
// eslint-disable-next-line no-restricted-imports -- the adapter's public API; the pattern stops one folder too early
import type { Sb1Login } from "../adapters/sb1/index.js";
import type { BankConfig } from "../config/index.js";
import type { MoneyResult } from "../core/index.js";
import { loadFacts } from "../facts/index.js";
import type { ConsentRepository } from "../store/index.js";
import {
  type BankRun,
  type CommandRun,
  fail,
  isStopped,
  loadAccessOrReport,
  showAccess,
  type Stop,
} from "./bank-run.js";
import {
  callLine,
  checkedActiveLine,
  checkedAfterEndLine,
  checkedNotActiveLine,
  failedLine,
  type Sb1SetupError,
} from "./output.js";
import { refreshAccess } from "./sb1-refresh.js";
import { sb1LoginOptions } from "./sb1-options.js";
import type { Sb1CheckSetup } from "./start.js";
import { isAfter } from "./stored-changes.js";

/** Steps 1 to 7. A failure is reported, and never stops the check of the next bank. */
export async function checkSb1Bank(
  run: BankRun,
  bank: BankConfig,
  setup: Sb1CheckSetup,
  stop: Stop,
): Promise<void> {
  const { command, bankId, timezone } = run;
  const { io, out } = command;
  const stored = await loadAccessOrReport(run);
  if (stored === null) return;
  const { current } = stored;
  // Not whether the counted end has passed: the access may outlive it.
  const needsRequest = current !== null && current.refreshToken !== null;
  if (isStopped(run, stop, needsRequest) || !needsRequest) {
    showAccess(run, stored, io.now());
    return;
  }
  const login = prepareLogin(command, bank, setup);
  if (!login.ok) {
    fail(run, failedLine(bankId, "check", login.error));
    showAccess(run, stored, io.now());
    return;
  }

  const checked = await askBank(run, setup.consents, login.value, current.id);
  const newest = await loadAccessOrReport(run);
  if (newest === null) return;
  const now = io.now();
  showAccess(run, newest, now);
  if (checked === null) return;
  if (checked === "not-active") out(checkedNotActiveLine(bankId));
  else if (isAfter(checked.toISOString(), now)) out(checkedActiveLine(bankId, checked, timezone));
  else out(checkedAfterEndLine(bankId));
}

/** Step 5: what the request needs, in the SPEC's order; the first failure is the one reported. */
function prepareLogin(
  { io, err }: CommandRun,
  bank: BankConfig,
  { config, readClient }: Sb1CheckSetup,
): MoneyResult<Sb1Login, Sb1SetupError> {
  if (config === undefined) return { ok: false, error: { kind: "config-missing" } };
  const facts = loadFacts(io.factsPath);
  if (!facts.ok) return { ok: false, error: { kind: "facts-unreadable" } };
  const options = sb1LoginOptions(facts.value, config, bank);
  if (!options.ok) return options;
  const client = readClient(bank);
  if (!client.ok) return client;
  const login = createSb1Login(
    {
      http: (req) => io.http(req),
      client: client.value,
      now: () => io.now(),
      log: (entry) => {
        err(callLine(entry));
      },
    },
    options.value,
  );
  return { ok: true, value: login };
}

/** Step 6: one refresh. The end that it saved, or null when it failed, which is reported. */
async function askBank(
  run: BankRun,
  consents: ConsentRepository,
  login: Sb1Login,
  consentId: string,
): Promise<Date | "not-active" | null> {
  const { command, bankId } = run;
  const { io } = command;
  const refreshed = await refreshAccess(
    {
      consents,
      login: {
        refreshTokens: (req) => {
          // The claim was saved just before this call, and a saved claim counts as a change.
          command.begun = true;
          return login.refreshTokens(req);
        },
      },
      now: () => io.now(),
      sleep: (ms) => io.sleep(ms),
      randomBytes: (count) => io.randomBytes(count),
    },
    bankId,
    consentId,
    "ask",
  );
  if (refreshed.ok) return refreshed.value.consent.validUntil;
  const { error } = refreshed;
  if (error.kind === "consent-expired") return "not-active";
  fail(run, failedLine(bankId, "check", error.kind === "refresh-failed" ? error.cause : error));
  return null;
}
