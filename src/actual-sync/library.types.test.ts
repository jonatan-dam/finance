// T054 Library process: the types and signatures of src/actual-sync/SPEC.md § The client › Library process
// (acceptance criterion L1). They are not exported from index.ts, so the check compiles a small file next to
// the app's files and compares every type with the copy of the SPEC in tests/helpers/library-types.ts.
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { typeErrors } from "../../tests/helpers/type-check.js";

/** The names in each file. A function is compared with the type of that function in the copy. */
const FILES: readonly {
  readonly file: string;
  readonly types: readonly string[];
  readonly functions: Readonly<Record<string, string>>;
}[] = [
  {
    file: "library-client",
    types: ["ActualClientOptions"],
    functions: { createLibraryClient: "CreateLibraryClient" },
  },
  {
    file: "library-process",
    types: ["LibraryProcess", "StartLibrary", "LibraryProgram"],
    functions: { libraryStarter: "LibraryStarter" },
  },
  {
    file: "library-messages",
    types: ["LibraryStart", "ToLibrary", "LibraryErrorKind", "FromLibrary"],
    functions: {},
  },
  {
    file: "library-serve",
    types: ["LibraryCalls"],
    functions: { serveLibrary: "ServeLibrary" },
  },
];

const errorsFor = (file: string, pairs: readonly (readonly [app: string, spec: string])[]) =>
  typeErrors(
    `src/actual-sync/${file}.virtual.ts`,
    `import type * as App from "./${file}.js";
import type * as Spec from "../../tests/helpers/library-types.js";
type Equal<A, B> =
  (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2 ? true : false;
export const same: readonly true[] = [
${pairs.map(([app, spec]) => `  true satisfies Equal<${app}, ${spec}>,`).join("\n")}
];\n`,
  );

describe("L1 the types are exactly those of the SPEC", () => {
  for (const { file, types, functions } of FILES)
    it(`${file}.ts: ${[...types, ...Object.keys(functions)].join(", ")}`, () => {
      const pairs = [
        ...types.map((name) => [`App.${name}`, `Spec.${name}`] as const),
        ...Object.entries(functions).map(
          ([name, type]) => [`typeof App.${name}`, `Spec.${type}`] as const,
        ),
      ];
      expect(errorsFor(file, pairs)).toEqual([]);
    }, 30_000);
});
