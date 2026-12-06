#!/usr/bin/env node
// Owner-only CLI for the private-terms list: words that must never appear in the public repo
// (real names, employers, bank names, places, ...). Only salted SHA-256 hashes are stored, in a
// file OUTSIDE the repository. The term itself is never printed or logged.
//
// File: $FINANCE_PRIVATE_TERMS, else ~/.config/finance/private-terms.hashes
//   line 1: "# finance private-terms v1"
//   line 2: "salt <64 hex>"
//   then:   one line per term: its variant hashes (sha256 hex), separated by single spaces;
//           a term's number is its 1-based line position. A line with one hash (the older
//           format) still loads.
// Hash: sha256 over the UTF-8 bytes of (salt hex string + variant).
// Variants of a normalised term (duplicates and variants under 2 characters dropped):
//   (a) the normalised term itself              "kari j. hansen"   "1234.56.78901"
//   (b) word form: split on non-letter/digit    "kari j hansen"    "1234 56 78901"
//   (c) digits only, if (b) is digits/spaces                       "12345678901"
// The scanner (scripts/public-check.mjs) generates matching candidates from text.
//
// Usage: pnpm private-terms init | add | count | verify | remove <N>

import { createHash, randomBytes } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";

const HEADER = "# finance private-terms v1";

/** Path of the hashes file. */
export function termsFilePath() {
  return (
    process.env.FINANCE_PRIVATE_TERMS ||
    join(homedir(), ".config", "finance", "private-terms.hashes")
  );
}

/** NFKC, lower case, trimmed, internal whitespace runs collapsed to one space. */
export function normaliseTerm(s) {
  return s.normalize("NFKC").toLowerCase().trim().replace(/\s+/g, " ");
}

/** sha256 hex of salt + normalised term. */
export function hashTerm(salt, normalised) {
  return createHash("sha256")
    .update(salt + normalised, "utf8")
    .digest("hex");
}

/** Variant strings for one normalised term (see the file header). */
export function termVariants(normalised) {
  const word = normalised
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean)
    .join(" ");
  const variants = [normalised, word];
  if (/^\p{N}+( \p{N}+)*$/u.test(word)) variants.push(word.replace(/ /g, ""));
  return [...new Set(variants)].filter((v) => [...v].length >= 2);
}

/** Variant hashes for one normalised term. */
export const termHashes = (salt, normalised) =>
  termVariants(normalised).map((v) => hashTerm(salt, v));

function fail(code, message) {
  const err = new Error(message);
  err.code = code;
  return err;
}

/** Parse the file; returns {salt, terms: string[][]} (variant hashes per term). */
function readTermsFile(path) {
  let text;
  try {
    text = readFileSync(path, "utf8");
  } catch (e) {
    if (e.code === "ENOENT") {
      throw fail(
        "NO_TERMS_FILE",
        `private terms file missing: ${path}. Run: pnpm private-terms init, then pnpm private-terms add (once per term). Failing closed.`,
      );
    }
    throw fail(
      "BAD_TERMS_FILE",
      `private terms file unreadable: ${path} (${e.code}). Failing closed.`,
    );
  }
  const lines = text
    .split("\n")
    .map((l) => l.trim())
    .filter((l) => l !== "");
  const salt = /^salt ([0-9a-f]{64})$/.exec(lines[1] ?? "")?.[1];
  const terms = lines.slice(2).map((l) => l.split(/\s+/));
  if (lines[0] !== HEADER || !salt || !terms.flat().every((h) => /^[0-9a-f]{64}$/.test(h))) {
    throw fail("BAD_TERMS_FILE", `private terms file malformed: ${path}. Failing closed.`);
  }
  return { salt, terms };
}

/**
 * Load the hashes for scanning.
 * @returns {{salt: string, hashes: Map<string, number>}} hash -> term number (1-based)
 */
export function loadPrivateTerms(path = termsFilePath()) {
  const { salt, terms } = readTermsFile(path);
  if (terms.length === 0) {
    throw fail(
      "NO_TERMS",
      `private terms file has no terms: ${path}. Run: pnpm private-terms add (once per term). Failing closed.`,
    );
  }
  return { salt, hashes: new Map(terms.flatMap((hs, i) => hs.map((h) => [h, i + 1]))) };
}

/** Write atomically with mode 0600. */
function writeTermsFile(path, salt, terms) {
  const tmp = `${path}.tmp-${process.pid}`;
  writeFileSync(tmp, [HEADER, `salt ${salt}`, ...terms.map((hs) => hs.join(" ")), ""].join("\n"), {
    mode: 0o600,
  });
  renameSync(tmp, path);
}

/** Read one line from stdin without echo (TTY) or the first line of piped stdin. */
function readHiddenTerm() {
  const stdin = process.stdin;
  if (!stdin.isTTY) {
    return new Promise((resolve, reject) => {
      const chunks = [];
      stdin.on("data", (c) => chunks.push(c));
      stdin.on("end", () => resolve(Buffer.concat(chunks).toString("utf8").split(/\r?\n/)[0]));
      stdin.on("error", reject);
    });
  }
  return new Promise((resolve) => {
    let value = "";
    process.stderr.write("Term (hidden): ");
    stdin.setRawMode(true);
    stdin.setEncoding("utf8");
    const done = (result) => {
      stdin.setRawMode(false);
      stdin.pause();
      stdin.removeListener("data", onData);
      process.stderr.write("\n");
      resolve(result);
    };
    const onData = (chunk) => {
      for (const ch of chunk) {
        if (ch === "\r" || ch === "\n") return done(value);
        if (ch === "\u0003") {
          process.stderr.write("\naborted\n");
          process.exit(130);
        }
        if (ch === "\u007f" || ch === "\b") value = [...value].slice(0, -1).join("");
        else if (ch >= " ") value += ch;
      }
    };
    stdin.on("data", onData);
    stdin.resume();
  });
}

/** Read, normalise and validate a term; exits on invalid input. */
async function promptTerm() {
  const term = normaliseTerm(await readHiddenTerm());
  if ([...term].length < 2) {
    console.error("private-terms: term is empty or shorter than 2 characters; nothing done");
    process.exit(1);
  }
  return term;
}

async function main(argv) {
  const [cmd, arg] = argv;
  const path = termsFilePath();
  switch (cmd) {
    case "init": {
      if (existsSync(path)) {
        console.error(`private-terms: ${path} already exists; refusing to overwrite`);
        return 1;
      }
      mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
      writeTermsFile(path, randomBytes(32).toString("hex"), []);
      console.log(`Created ${path} (no terms yet). Add terms with: pnpm private-terms add`);
      return 0;
    }
    case "add":
    case "verify": {
      const { salt, terms } = readTermsFile(path);
      const hashes = termHashes(salt, await promptTerm());
      // Listed if any variant is already stored: the scanner would then catch it anyway.
      const index = terms.findIndex((hs) => hs.some((h) => hashes.includes(h))) + 1;
      if (cmd === "verify") {
        console.log(index ? `listed as #${index}` : "not listed");
      } else if (index) {
        console.log(`Already listed as #${index}`);
      } else {
        writeTermsFile(path, salt, [...terms, hashes]);
        console.log(`Added private term #${terms.length + 1}`);
      }
      return 0;
    }
    case "count": {
      const { terms } = readTermsFile(path);
      console.log(`${terms.length} private terms in ${path}`);
      return 0;
    }
    case "remove": {
      const { salt, terms } = readTermsFile(path);
      const n = Number(arg);
      if (!Number.isInteger(n) || n < 1 || n > terms.length) {
        console.error(`private-terms: remove needs a term number between 1 and ${terms.length}`);
        return 2;
      }
      writeTermsFile(
        path,
        salt,
        terms.filter((_, i) => i !== n - 1),
      );
      console.log(`Removed private term #${n} (later terms move up one number)`);
      return 0;
    }
    default:
      console.error("usage: private-terms init | add | count | verify | remove <N>");
      return 2;
  }
}

if (import.meta.main) {
  main(process.argv.slice(2)).then(
    (code) => process.exit(code),
    (e) => {
      console.error(`private-terms: ${e.message}`);
      process.exit(1);
    },
  );
}
