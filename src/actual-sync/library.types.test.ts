// T054 and T057 Library process and library calls: the types and signatures of src/actual-sync/SPEC.md § The
// client › Library process and › Library calls (acceptance criteria L1 and B1). They are not exported from index.ts, so the check compiles a small file next to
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

/** The two files of § Library calls that T057 adds. */
const CALL_FILES: typeof FILES = [
  { file: "library-fetch", types: ["GuardedFetch"], functions: { guardFetch: "GuardFetch" } },
  {
    file: "library-calls",
    types: ["ActualLibrary", "NewTransaction", "LoadedLibrary"],
    functions: { libraryCalls: "LibraryCallsOf" },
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

for (const [title, files] of [
  ["L1 the types are exactly those of the SPEC", FILES],
  ["B1 the types of the library calls are exactly those of the SPEC", CALL_FILES],
] as const)
  describe(title, () => {
    for (const { file, types, functions } of files)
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
