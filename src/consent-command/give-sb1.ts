// `give` for an SB1 bank (SPEC.md § The commands for an SB1 bank and § Details of give, T178, ADR 0024), a first login or
// a renewal. The app cannot end a login at the bank, so the order of saves and requests is the point of this file: until
// when a login may last is in the store before the code is exchanged, and its refresh token before the accounts are asked
// for. The access in use changes only once they are linked. The access token is in no line and in no document.
// eslint-disable-next-line no-restricted-imports -- the adapter's public API; the pattern stops one folder too early
import type { Sb1AccountList, Sb1LoginError, TokenGrant } from "../adapters/sb1/index.js";
import { ask, askForCode } from "./approval.js";
import {
  type BankRun,
  bankRun,
  changeAccess,
  clearLogin,
  type CommandRun,
  createLogin,
  createReader,
  loadAccessOrReport,
  showAccess,
} from "./bank-run.js";
import { CONSENT_ID_BYTES, MS_PER_DAY, NOTE_EXTRA_DAYS, STATE_BYTES } from "./limits.js";
import { askForLinks, sortAccounts } from "./linking.js";
import {
  accessLastsLine,
  failedLine,
  leftOutLine,
  listErrorsLine,
  notChangedLine,
  notLinkedLine,
  stoppedLine,
  UNEXPECTED,
} from "./output.js";
import { randomText } from "./random-text.js";
import type { GiveAccessReady } from "./start.js";
import {
  type AccessLinks,
  addPossibleSession,
  isAfter,
  removePossibleSession,
  saveLogin,
  startUsing,
} from "./stored-changes.js";

/** A login as it is stored until its accounts are linked. */
type Login = { readonly refreshToken: string; readonly validUntil: string };

/** How far the run has come; an exception is handled by it. */
type Progress = {
  /** The entry of this run in `mayBeOpen`: the note of step 2, or from step 4 to step 6 the end of the login. */
  lasting: string | null;
  /** The login that step 4 saved, until step 6 uses it or step 7 begins. */
  unlinked: Login | null;
};

type Run = Pick<CommandRun, "io" | "out" | "err"> & {
  readonly ready: GiveAccessReady;
  readonly bank: BankRun;
  readonly progress: Progress;
};

/** Steps 1 to 7. Never rejects; the caller closes the store. */
export async function giveAccess(command: CommandRun, ready: GiveAccessReady): Promise<0 | 1 | 2> {
  const { io, out, err } = command;
  const bank = bankRun(command, ready);
  const run: Run = { io, out, err, ready, bank, progress: { lasting: null, unlinked: null } };
  try {
    const isUsed = await logIn(run);
    await cleanUp(run);
    return await summary(run, isUsed);
  } catch {
    return await afterException(run);
  }
}

/** Steps 1 to 6; true when imports now use the new login. */
async function logIn(run: Run): Promise<boolean> {
  const grant = await getGrant(run);
  if (grant === null) return false;
  const { accessToken, refreshToken, refreshTokenUntil } = grant;
  const login: Login = { refreshToken, validUntil: refreshTokenUntil.toISOString() };
  if (!(await keepLogin(run, login))) return false;
  if (run.io.stopped()) {
    run.err(notLinkedLine(run.ready.bankId, "stopped"));
    return false;
  }
  const links = await link(run, accessToken, login);
  return links !== null && (await use(run, login, links));
}

// ---- Steps 1 to 3 ----

async function getGrant(run: Run): Promise<TokenGrant | null> {
  const { io, ready, bank } = run;
  const { redirectUrl } = ready;
  const state = randomText(io, STATE_BYTES, "base64url");
  const login = createLogin(bank.command, ready.client, ready.loginOptions);
  const address = login.loginUrl({ redirectUrl, state });
  const code = await askForCode(run, { ...ready, address, state });
  if (code === null || !(await noteExchange(run))) return null;

  // Reads no stop signal: once begun, the exchange is finished.
  const grant = await login.exchangeCode({ code, state, expectedState: state, redirectUrl });
  if (grant.ok) return grant.value;
  // An exchange cannot give this kind, so what it says about a login is not known.
  const error: Sb1LoginError =
    grant.error.kind === "consent-expired"
      ? { kind: "invalid-response", detail: "shape" }
      : grant.error;
  run.err(failedLine(ready.bankId, "exchange", error));
  if (madeNoLogin(error)) await removeNote(run);
  return null;
}

/** Step 2; false when the code must not be exchanged. */
async function noteExchange(run: Run): Promise<boolean> {
  const { io, ready, err, bank, progress } = run;
  if (io.stopped()) {
    err(stoppedLine(ready.bankId));
    return false;
  }
  const days = ready.loginOptions.refreshTokenDays + NOTE_EXTRA_DAYS;
  const note = new Date(io.now().getTime() + days * MS_PER_DAY).toISOString();
  if (!(await changeAccess(bank, (newest) => addPossibleSession(newest, note)))) return false;
  progress.lasting = note;
  if (!io.stopped()) return true;
  err(stoppedLine(ready.bankId));
  // No code was exchanged, so no login can exist.
  await removeNote(run);
  return false;
}

async function removeNote({ bank, progress }: Run): Promise<void> {
  const { lasting } = progress;
  if (lasting === null) return;
  if (await changeAccess(bank, (newest) => removePossibleSession(newest, lasting)))
    progress.lasting = null;
}

/** True when the error says that the bank gave no tokens for the code. */
function madeNoLogin(error: Sb1LoginError): boolean {
  switch (error.kind) {
    case "code-refused":
    case "state-mismatch":
    case "rate-limited":
      return true;
    case "client-error":
      return error.status >= 400 && error.status <= 499;
    default:
      return false;
  }
}

// ---- Steps 4 to 6 ----

/** Step 4; false when the login could not be saved. The note then stays, and the access token is not used. */
async function keepLogin({ bank, progress }: Run, login: Login): Promise<boolean> {
  const { lasting } = progress;
  if (lasting === null || !(await changeAccess(bank, saveLogin(login, lasting)))) return false;
  progress.lasting = login.validUntil;
  progress.unlinked = login;
  return true;
}

/** Step 5; null when there are no links, which is reported. */
async function link(run: Run, accessToken: string, login: Login): Promise<AccessLinks | null> {
  const { io, ready, err, bank } = run;
  const { bankId } = ready;
  const reader = createReader(bank.command, ready.readerOptions);
  const list = await reader.listAccounts(accessToken);
  if (!list.ok) {
    err(failedLine(bankId, "listing the accounts", list.error));
    return null;
  }
  // The questions know an account by its uid; here that is the account key.
  const sorted = sortAccounts(
    list.value.accounts.map(({ accountKey, ...account }) => ({ uid: accountKey, ...account })),
  );
  reportLeftOut(run, sorted.otherCurrency, list.value);
  if (sorted.usable.length === 0 || !isAfter(login.validUntil, io.now())) {
    err(notLinkedLine(bankId, "nothing-to-link"));
    return null;
  }
  const earlier = (ready.earlier?.links ?? []).map(({ accountId, accountKey, matchKey }) => ({
    accountId,
    uid: accountKey,
    matchKey,
  }));
  const links = await askForLinks(sorted, ready.accountIds, earlier, (prompt) =>
    ask(io, prompt, false),
  );
  if (links.ok)
    return links.value.map(({ accountId, uid, matchKey }) => ({
      accountId,
      accountKey: uid,
      matchKey,
    }));
  err(notLinkedLine(bankId, links.error));
  return null;
}

/** Says which accounts of the list cannot be linked, and that one can be missing. */
function reportLeftOut({ ready, err }: Run, otherCurrency: number, list: Sb1AccountList): void {
  const { bankId } = ready;
  const { accountsWithoutKey, accountsWithoutOwner, incomplete } = list;
  if (otherCurrency > 0) err(leftOutLine(bankId, otherCurrency, "in another currency"));
  if (accountsWithoutKey > 0) err(leftOutLine(bankId, accountsWithoutKey, "without an id"));
  if (accountsWithoutOwner > 0)
    err(
      leftOutLine(
        bankId,
        accountsWithoutOwner,
        "that this route cannot import, such as credit cards",
      ),
    );
  if (incomplete) err(listErrorsLine(bankId));
}

/** Step 6. */
async function use(run: Run, login: Login, links: AccessLinks): Promise<boolean> {
  const { io, ready, bank, progress } = run;
  const id = randomText(io, CONSENT_ID_BYTES, "hex");
  const edit = startUsing(login, id, links, ready.earlier?.links ?? null);
  if (!(await changeAccess(bank, edit))) return false;
  progress.lasting = null;
  progress.unlinked = null;
  return true;
}

// ---- Step 7 and the summary ----

/** Step 7: the refresh token of a login that is not used leaves the store. Its end stays in `mayBeOpen`. */
async function cleanUp({ bank, progress }: Run): Promise<void> {
  const { unlinked } = progress;
  if (unlinked === null) return;
  // Before the change, so that an exception does not make it a second time.
  progress.unlinked = null;
  await clearLogin(bank, unlinked.refreshToken);
}

async function summary({ io, ready, err, bank }: Run, isUsed: boolean): Promise<0 | 2> {
  const stored = await loadAccessOrReport(bank);
  if (stored !== null) showAccess(bank, stored, io.now());
  if (!isUsed) err(notChangedLine(ready.bankId));
  return isUsed && stored !== null ? 0 : 2;
}

/** Says until when a login may last. Nothing of the exception is read, and no question is asked. */
async function afterException(run: Run): Promise<1 | 2> {
  const { ready, err, bank, progress } = run;
  err(UNEXPECTED);
  if (!bank.command.begun) return 1;
  if (progress.lasting !== null)
    err(accessLastsLine(ready.bankId, [progress.lasting], ready.timezone));
  try {
    await cleanUp(run);
  } catch {
    // one exception was reported already, and the end of the login is in the store
  }
  return 2;
}
