// pnpm fixtures:check — every JSON file under fixtures/ and tests/golden/ must parse and carry
// top-level "_synthetic": true. Exit 1 on any failure.
import { readFileSync } from "node:fs";
import { checkFixture } from "../tools/public-check-rules.mjs";
import { repoFiles } from "./repo-files.mjs";

const targets = repoFiles().filter((p) => /^(fixtures|tests\/golden)\/.*\.json$/.test(p));
const findings = targets.flatMap((p) => checkFixture(p, readFileSync(p, "utf8")));
for (const f of findings)
  console.error(
    `fixtures:check: ${f.source ?? ""}${f.line ? `:${f.line}` : ""} ${f.detail ?? f.check}`,
  );
console.log(
  findings.length
    ? `fixtures:check: FAIL (${findings.length})`
    : `fixtures:check: PASS (${targets.length} files)`,
);
process.exit(findings.length ? 1 : 0);
