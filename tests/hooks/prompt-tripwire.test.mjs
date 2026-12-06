// A4: the UserPromptSubmit tripwire blocks real-looking numbers and tokens, and lets the
// public agency account number and ordinary text through. The prompt is never echoed.

import assert from "node:assert/strict";
import { test } from "node:test";
import { validNationalId } from "../../tools/validators.mjs";
import {
  genAccount,
  genBearer,
  genCard,
  genJwt,
  genNationalId,
  makeTermsFile,
} from "../public-check/helpers.mjs";
import { REPO, hookEnv, runHook } from "./helpers.mjs";

const env = hookEnv({ CLAUDE_PROJECT_DIR: REPO });
const prompt = (text) =>
  runHook(
    "prompt-tripwire.mjs",
    { hook_event_name: "UserPromptSubmit", session_id: "s", cwd: REPO, prompt: text },
    env,
  );

function assertBlocked(text, id) {
  const r = prompt(text);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.json?.decision, "block");
  assert.match(r.json.reason, new RegExp(id));
  assert.match(r.json.reason, /without real numbers/);
  assert.equal(r.json.hookSpecificOutput?.suppressOriginalPrompt, true);
  return r;
}

test("blocks a MOD11-valid account number, without echoing it", () => {
  let acct;
  do acct = genAccount();
  while (validNationalId(acct) === "valid"); // reported as national-id, not in dotted form
  const shown = `${acct.slice(0, 4)}.${acct.slice(4, 6)}.${acct.slice(6)}`;
  const r = assertBlocked(`My loan is paid from ${shown} every month`, "account-number");
  assert.ok(!r.stdout.includes(acct) && !r.stdout.includes(shown));
});

test("blocks a valid national ID number, without echoing it", () => {
  const id = genNationalId();
  const r = assertBlocked(`fnr ${id}`, "national-id");
  assert.ok(!r.stdout.includes(id));
});

test("blocks card numbers, JWTs and Bearer tokens", () => {
  assertBlocked(`card ${genCard()}`, "card-number");
  assertBlocked(`token ${genJwt()}`, "jwt");
  assertBlocked(`header: Authorization: ${genBearer()}`, "bearer");
});

test("allows the published agency account number and ordinary text", () => {
  for (const text of [
    "Pay the student loan to 7694.05.20300 as usual",
    "Plan the deduplication of pending and booked transactions.",
    "",
  ]) {
    const r = prompt(text);
    assert.equal(r.status, 0, r.stderr);
    assert.equal(r.stdout.trim(), "", `unexpected output for: ${text}`);
  }
});

test("does not check private terms", () => {
  const r = runHook(
    "prompt-tripwire.mjs",
    { prompt: "zebrafjord is fine to mention here", cwd: REPO },
    hookEnv({ CLAUDE_PROJECT_DIR: REPO, FINANCE_PRIVATE_TERMS: makeTermsFile() }),
  );
  assert.equal(r.stdout.trim(), "");
});
