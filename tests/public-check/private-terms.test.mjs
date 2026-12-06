// private-terms CLI and library: init/add/count/verify/remove, no echo, fail-closed loading.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import {
  hashTerm,
  loadPrivateTerms,
  normaliseTerm,
  termVariants,
} from "../../scripts/private-terms.mjs";
import { scanText } from "../../scripts/public-check.mjs";
import { TERMS_CLI, genAccount, leaksTerm, tempDir } from "./helpers.mjs";

function cli(file, args, input = "") {
  const r = spawnSync(process.execPath, [TERMS_CLI, ...args], {
    env: { ...process.env, FINANCE_PRIVATE_TERMS: file },
    input,
    encoding: "utf8",
  });
  return { status: r.status, out: `${r.stdout}\n${r.stderr}` };
}

test("normaliseTerm: NFKC, lower case, trimmed, whitespace collapsed", () => {
  assert.equal(normaliseTerm("  Quillon \t\n  VETTESTAD "), "quillon vettestad");
  assert.equal(normaliseTerm("Ｚｅｂｒａｆｊｏｒｄ"), "zebrafjord"); // full-width letters
});

test("CLI lifecycle without ever echoing a term", () => {
  const file = join(tempDir("pc-cli-"), "nested", "dir", "private-terms.hashes");
  const outputs = [];
  const run = (args, input) => {
    const r = cli(file, args, input);
    outputs.push(r.out);
    return r;
  };

  assert.equal(run(["init"]).status, 0);
  assert.equal(statSync(file).mode & 0o777, 0o600);
  assert.equal(statSync(join(file, "..")).mode & 0o777, 0o700);
  const again = run(["init"]);
  assert.equal(again.status, 1);
  assert.match(again.out, /already exists/);

  assert.match(run(["add"], "Zebrafjord\nsecond line ignored\n").out, /Added private term #1/);
  assert.match(run(["add"], "  ZEBRAFJORD  \n").out, /Already listed as #1/);
  assert.match(run(["add"], "Quillon   Vettestad").out, /Added private term #2/);
  assert.match(run(["add"], "Blåbærbanken\n").out, /Added private term #3/);
  const tooShort = run(["add"], "x\n");
  assert.equal(tooShort.status, 1);
  assert.equal(run(["add"], "   \n").status, 1);

  assert.match(run(["count"]).out, /^3 private terms in /);
  assert.match(run(["verify"], "quillon vettestad\n").out, /listed as #2/);
  assert.match(run(["verify"], "nothing like it\n").out, /not listed/);

  assert.equal(run(["remove", "1"]).status, 0);
  assert.match(run(["count"]).out, /^2 private terms/);
  assert.match(run(["verify"], "Quillon Vettestad\n").out, /listed as #1/);
  assert.equal(run(["remove", "9"]).status, 2);
  assert.equal(run(["bogus"]).status, 2);

  const stored = readFileSync(file, "utf8");
  assert.ok(!leaksTerm(stored), "file stores hashes only");
  assert.match(
    stored,
    /^# finance private-terms v1\nsalt [0-9a-f]{64}\n([0-9a-f]{64}( [0-9a-f]{64})*\n){2}$/,
  );
  for (const out of outputs) assert.ok(!leaksTerm(out), `term echoed: ${out.length} chars`);

  const loaded = loadPrivateTerms(file);
  assert.equal(loaded.hashes.get(hashTerm(loaded.salt, "blåbærbanken")), 2);
});

test("loadPrivateTerms fails closed: missing file, no terms, malformed", () => {
  const dir = tempDir("pc-load-");
  const missing = join(dir, "missing.hashes");
  assert.throws(
    () => loadPrivateTerms(missing),
    (e) =>
      e.code === "NO_TERMS_FILE" &&
      e.message.includes("pnpm private-terms init") &&
      e.message.includes("Failing closed"),
  );
  const empty = join(dir, "empty.hashes");
  writeFileSync(empty, `# finance private-terms v1\nsalt ${"ab".repeat(32)}\n`);
  assert.throws(
    () => loadPrivateTerms(empty),
    (e) => e.code === "NO_TERMS" && /Failing closed/.test(e.message),
  );
  const bad = join(dir, "bad.hashes");
  writeFileSync(bad, "not a terms file\n");
  assert.throws(
    () => loadPrivateTerms(bad),
    (e) => e.code === "BAD_TERMS_FILE",
  );
});

/** Add terms through the CLI (piped stdin) into a fresh file; returns the loaded terms. */
function cliTerms(...terms) {
  const file = join(tempDir("pc-variants-"), "private-terms.hashes");
  assert.equal(cli(file, ["init"]).status, 0);
  terms.forEach((t, i) =>
    assert.match(cli(file, ["add"], `${t}\n`).out, new RegExp(`Added private term #${i + 1}`)),
  );
  return { file, loaded: loadPrivateTerms(file) };
}
const hits = (loaded, text) => scanText(text, { privateTerms: loaded }).map((f) => f.detail);

test("termVariants: normalised, word form, digits only", () => {
  assert.deepEqual(termVariants("kari j. hansen"), ["kari j. hansen", "kari j hansen"]);
  assert.deepEqual(termVariants("1234.56.78901"), [
    "1234.56.78901",
    "1234 56 78901",
    "12345678901",
  ]);
  assert.deepEqual(termVariants("12345678901"), ["12345678901"]);
  assert.deepEqual(termVariants("c++"), ["c++"]); // a one-letter word form is dropped
});

test('punctuation variants: "Quillon J. Vettestad" with or without the dot', () => {
  const { file, loaded } = cliTerms("Quillon J. Vettestad");
  assert.deepEqual(hits(loaded, "from Quillon J Vettestad"), ["private term #1"]);
  assert.deepEqual(hits(loaded, "from quillon j. vettestad,"), ["private term #1"]);
  assert.deepEqual(hits(loaded, "from QUILLON\nJ. VETTESTAD"), ["private term #1"]);
  assert.deepEqual(hits(loaded, "from Quillon K. Vettestad"), []);
  assert.match(cli(file, ["verify"], "quillon j vettestad\n").out, /listed as #1/);
  assert.match(cli(file, ["add"], "Quillon J Vettestad\n").out, /Already listed as #1/);
  assert.match(cli(file, ["count"]).out, /^1 private terms/);
});

test("digit terms match dotted, spaced, dashed and plain forms, either way round", () => {
  const a = genAccount();
  const forms = [
    `${a.slice(0, 4)}.${a.slice(4, 6)}.${a.slice(6)}`,
    `${a.slice(0, 4)} ${a.slice(4, 6)} ${a.slice(6)}`,
    `${a.slice(0, 4)}-${a.slice(4, 6)}-${a.slice(6)}`,
    a,
  ];
  for (const added of [forms[0], forms[3]]) {
    const { loaded } = cliTerms(added);
    for (const form of forms) {
      const found = scanText(`konto ${form} betalt`, { privateTerms: loaded }).filter(
        (f) => f.check === "private-term",
      );
      assert.deepEqual(
        found.map((f) => f.detail),
        ["private term #1"],
        `added ${added.length}, text ${form.length}`,
      );
    }
    assert.deepEqual(hits(loaded, `${a.slice(0, 5)} ${a.slice(5)}0`), []);
  }
});

test("an old file with one hash per line still loads", () => {
  const salt = "cd".repeat(32);
  const file = join(tempDir("pc-old-"), "old.hashes");
  writeFileSync(
    file,
    [
      "# finance private-terms v1",
      `salt ${salt}`,
      hashTerm(salt, "zebrafjord"),
      hashTerm(salt, "quillon vettestad"),
      "",
    ].join("\n"),
  );
  const loaded = loadPrivateTerms(file);
  assert.equal(loaded.hashes.size, 2);
  assert.deepEqual(hits(loaded, "Zebrafjord and Quillon  Vettestad"), [
    "private term #1",
    "private term #2",
  ]);
  assert.match(cli(file, ["count"]).out, /^2 private terms/);
  assert.match(cli(file, ["verify"], "Quillon Vettestad\n").out, /listed as #2/);
  assert.match(cli(file, ["add"], "Blåbærbanken\n").out, /Added private term #3/);
  assert.equal(loadPrivateTerms(file).hashes.size, 3);
});
