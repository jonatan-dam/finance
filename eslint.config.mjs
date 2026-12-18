// ESLint flat config: typescript-eslint strict type-checked rules, plus module boundaries.
import tseslint from "typescript-eslint";

const crossModuleDeepImport = {
  // From inside src/<module>/, another module may only be imported through its index.ts.
  regex: String.raw`^(\.\./)+(adapters/)?[a-z-]+/(?!index(\.js|\.ts)?$).+`,
  message: "Import other modules only through src/<module>/index.ts.",
};

export default tseslint.config(
  { ignores: ["node_modules/", "coverage/", ".cache/", ".scratch/", "**/*.mjs", "**/*.js"] },
  ...tseslint.configs.strictTypeChecked,
  {
    languageOptions: {
      parserOptions: { projectService: true, tsconfigRootDir: import.meta.dirname },
    },
    rules: {
      "no-restricted-imports": ["error", { patterns: [crossModuleDeepImport] }],
      "no-console": "error",
    },
  },
  {
    files: ["src/**/*.test.ts", "tests/**/*.ts"],
    rules: { "no-console": "off" },
  },
);
