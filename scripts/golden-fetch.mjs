// pnpm golden:fetch — download third-party reference files (e.g. published withholding tables)
// into .cache/ (gitignored) and verify each against a pinned SHA-256. Never commit these files:
// their reuse terms are unknown. Sources are pinned in tests/golden/sources.json by task T003.
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";

const manifest = "tests/golden/sources.json";
const sources = existsSync(manifest)
  ? (JSON.parse(readFileSync(manifest, "utf8")).sources ?? [])
  : [];
if (sources.length === 0) {
  console.log("golden:fetch: no sources pinned yet (task T003 adds them)");
  process.exit(0);
}
mkdirSync(".cache/golden", { recursive: true });
let failed = 0;
for (const { name, url, sha256 } of sources) {
  const res = await fetch(url);
  if (!res.ok) {
    console.error(`golden:fetch: ${name}: HTTP ${res.status}`);
    failed++;
    continue;
  }
  const buf = Buffer.from(await res.arrayBuffer());
  const got = createHash("sha256").update(buf).digest("hex");
  if (got !== sha256) {
    console.error(`golden:fetch: ${name}: checksum mismatch (got ${got})`);
    failed++;
    continue;
  }
  writeFileSync(`.cache/golden/${name}`, buf);
  console.log(`golden:fetch: ${name} OK`);
}
process.exit(failed ? 1 : 0);
