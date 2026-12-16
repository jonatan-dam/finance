// Compiles a piece of TypeScript against the project's tsconfig at test time, so a type that differs
// from the SPEC fails a test and not only `pnpm typecheck` (T033). Test code only.
import ts from "typescript";
import { repoPath } from "./json.js";

/**
 * Type errors in `source`, compiled as if it were the file `virtualFile` (repo-relative, e.g.
 * "src/config/check.virtual.ts"), so relative imports resolve from that folder.
 */
export function typeErrors(virtualFile: string, source: string): string[] {
  const read = ts.readConfigFile(repoPath("tsconfig.json"), (p) => ts.sys.readFile(p));
  const tsconfig: unknown = read.config;
  const options = ts.parseJsonConfigFileContent(tsconfig, ts.sys, repoPath(".")).options;
  const virtual = repoPath(virtualFile);
  const host = ts.createCompilerHost(options);
  const fileExists = host.fileExists.bind(host);
  const readFile = host.readFile.bind(host);
  const getSourceFile = host.getSourceFile.bind(host);
  host.fileExists = (f) => f === virtual || fileExists(f);
  host.readFile = (f) => (f === virtual ? source : readFile(f));
  host.getSourceFile = (f, language, onError, create) =>
    f === virtual
      ? ts.createSourceFile(f, source, language)
      : getSourceFile(f, language, onError, create);
  const program = ts.createProgram([virtual], options, host);
  return ts
    .getPreEmitDiagnostics(program, program.getSourceFile(virtual))
    .map((d) => ts.flattenDiagnosticMessageText(d.messageText, "\n"));
}
