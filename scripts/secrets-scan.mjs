// pnpm secrets:scan — gitleaks (redacted) over the files git would publish, copied to a temp dir
// so gitignored files (node_modules, local .env) are not scanned. Exit 1 on findings.
import { readFileSync } from "node:fs";
import { gitleaksFiles } from "../tools/gitleaks.mjs";
import { repoFiles } from "./repo-files.mjs";

const files = repoFiles().map((p) => [p, readFileSync(p)]);
const findings = gitleaksFiles(files);
for (const f of findings)
  console.error(
    `secrets:scan: ${f.source ?? ""}${f.line ? `:${f.line}` : ""} ${f.detail ?? f.check}`,
  );
console.log(
  findings.length
    ? `secrets:scan: FAIL (${findings.length})`
    : `secrets:scan: PASS (${files.length} files)`,
);
process.exit(findings.length ? 1 : 0);
