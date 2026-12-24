// The network rules in .claude/settings.json. A WebFetch allow rule also opens its host to sandboxed
// shell commands, so every such host has to be on the sandbox's deny list too (which WebFetch
// ignores). Source: code.claude.com/docs sandbox-reference and settings-reference, 2026-12-24.

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { REPO } from "./helpers.mjs";

const settings = JSON.parse(readFileSync(join(REPO, ".claude", "settings.json"), "utf8"));
const { allowedDomains, deniedDomains } = settings.sandbox.network;
const fetchHosts = settings.permissions.allow
  .map((r) => /^WebFetch\(domain:(.+)\)$/.exec(r)?.[1])
  .filter(Boolean);
/** An entry covers its exact host; "*.x" covers every subdomain of x, but not x. */
const covers = (entry, host) =>
  entry.startsWith("*.") ? host.endsWith(entry.slice(1)) : entry === host;
const denied = (host) => deniedDomains.some((d) => covers(d, host));

test("shell commands reach the npm registry and no host that WebFetch may read", () => {
  assert.deepEqual(allowedDomains, ["registry.npmjs.org"]);
  assert.ok(!denied("registry.npmjs.org"));
  assert.ok(fetchHosts.length > 10);
  for (const h of fetchHosts) assert.ok(denied(h), `${h} is open to shell commands`);
  for (const h of ["api.github.com", "raw.githubusercontent.com"]) assert.ok(denied(h), h);
  for (const d of deniedDomains) assert.match(d, /^(\*\.)?[a-z0-9-]+(\.[a-z0-9-]+)+$/); // no other "*"
});

test("WebFetch may read the authorities with and without www", () => {
  const names = "skatteetaten regjeringen lovdata stortinget lanekassen finanstilsynet";
  for (const n of names.split(" "))
    for (const h of [`${n}.no`, `www.${n}.no`]) assert.ok(fetchHosts.includes(h), h);
  assert.ok(!settings.permissions.allow.includes("WebFetch"));
  assert.ok(!fetchHosts.some((h) => h.includes("*")));
});
