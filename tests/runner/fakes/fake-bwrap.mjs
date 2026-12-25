#!/usr/bin/env node
// A stand-in for bwrap: logs the call, then runs the command after "--" without any box.
// (The real box is tested in box.test.mjs, where the machine allows it.)
import { spawnSync } from "node:child_process";
import { appendFileSync } from "node:fs";

const argv = process.argv.slice(2);
const i = argv.indexOf("--");
const cwd = argv[argv.indexOf("--chdir") + 1];
if (process.env.FAKE_LOG)
  appendFileSync(
    process.env.FAKE_LOG,
    `${JSON.stringify({ bin: "bwrap", argv, env: process.env, cwd })}\n`,
  );
const r = spawnSync(argv[i + 1], argv.slice(i + 2), { cwd, stdio: "inherit" });
process.exit(r.status ?? 1);
