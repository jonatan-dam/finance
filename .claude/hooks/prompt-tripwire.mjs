#!/usr/bin/env node
// UserPromptSubmit tripwire: blocks prompts that contain credential-like or real-data values
// (MOD11 account numbers, national ID numbers, NO IBANs, card numbers, JWTs, Bearer tokens,
// PEM blocks; see tools/patterns.mjs, kind "prompt"). Private terms are NOT checked here: the
// owner may describe their situation; the guard keeps it out of the repository.
// The prompt is never written anywhere, and the block message leaves it out.

import { emit, importRepo, readInput, repoRoot } from "./lib.mjs";

const input = readInput();
const prompt = typeof input.prompt === "string" ? input.prompt : "";
const { detectPatterns } = await importRepo(repoRoot(input), "tools/patterns.mjs");
const hits = detectPatterns(prompt, { kind: "prompt" });

if (hits.length) {
  const list = hits.slice(0, 10).map((h) => `${h.id} ${h.redacted} (line ${h.line})`);
  emit({
    decision: "block",
    reason:
      `Prompt blocked: it looks like it contains real data or a credential: ${list.join(", ")}. ` +
      "Describe the situation without real numbers, IDs or tokens (shape only, or synthetic values).",
    hookSpecificOutput: { hookEventName: "UserPromptSubmit", suppressOriginalPrompt: true },
  });
}
process.exit(0);
