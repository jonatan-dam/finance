// A4: detector tests. All "real-looking" values are generated at runtime.
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  ALLOWED_TEST_CARDS,
  SYNTHETIC_ACCOUNT_NUMBERS,
  detectPatterns,
  ibanValid,
  luhn,
  mod11Account,
  validNationalId,
} from "../../tools/patterns.mjs";
import {
  genAccount,
  genBearer,
  genCard,
  genIban,
  genJwt,
  genNationalId,
  pemHeader,
} from "./helpers.mjs";

const ids = (text, kind = "repo") => detectPatterns(text, { kind }).map((f) => f.id);

test("validators agree with the runtime generators", () => {
  for (let i = 0; i < 50; i++) {
    assert.ok(mod11Account(genAccount()));
    assert.equal(validNationalId(genNationalId()), "valid");
    assert.equal(validNationalId(genNationalId({ synthetic: true })), "synthetic");
    assert.ok(luhn(genCard()));
    assert.ok(ibanValid(genIban()));
  }
});

test("MOD11-valid account number is flagged in all three formats", () => {
  for (let i = 0; i < 20; i++) {
    const a = genAccount();
    if (validNationalId(a)) continue; // reported as national-id instead (covered below)
    for (const form of [
      `${a.slice(0, 4)}.${a.slice(4, 6)}.${a.slice(6)}`,
      `${a.slice(0, 4)} ${a.slice(4, 6)} ${a.slice(6)}`,
      a,
    ]) {
      const found = detectPatterns(`Til konto: ${form}.`);
      assert.deepEqual(
        found.map((f) => f.id),
        ["account-number"],
        form.length + " chars",
      );
      assert.ok(!found[0].redacted.includes(a.slice(2, 10)));
      assert.match(found[0].redacted, /^\d\d\*\*\*\d$/);
    }
  }
});

test("account number: invalid check digit and longer numbers are not flagged", () => {
  const a = genAccount();
  const bad = a.slice(0, 10) + ((Number(a[10]) + 1) % 10);
  assert.ok(!mod11Account(bad));
  assert.ok(!ids(bad).includes("account-number"));
  assert.ok(!ids(`9${a}9`).includes("account-number"));
  assert.ok(!ids(`${a}.5`).includes("account-number"));
  assert.ok(!ids(`5.${a}`).includes("account-number"));
});

test("public payee account 7694.05.20300 is allowed", () => {
  assert.deepEqual(ids("Betal til 7694.05.20300 eller 76940520300."), []);
  assert.deepEqual(ids(genIban("76940520300")), []);
});

test("national ID is flagged; Tenor synthetic (+80 month) is not", () => {
  const id = genNationalId();
  assert.deepEqual(ids(`fnr ${id}`), ["national-id"]);
  const syn = genNationalId({ synthetic: true });
  assert.ok(!ids(syn).includes("national-id"));
  // Tenor IDs still pass the account MOD11 check; fixtures list them as synthetic accounts.
  SYNTHETIC_ACCOUNT_NUMBERS.push(syn);
  try {
    assert.deepEqual(ids(syn), []);
  } finally {
    SYNTHETIC_ACCOUNT_NUMBERS.pop();
  }
});

test("IBAN, card, JWT, Bearer and PEM are flagged", () => {
  const iban = genIban();
  assert.deepEqual(ids(iban), ["iban-no"]);
  assert.deepEqual(ids(iban.replace(/^(.{4})(.{4})(.{4})/, "$1 $2 $3 ")), ["iban-no"]);
  const card = genCard();
  assert.deepEqual(ids(card), ["card-number"]);
  assert.deepEqual(ids(card.match(/.{4}/g).join(" ")), ["card-number"]);
  assert.deepEqual(ids(card.match(/.{4}/g).join("-")), ["card-number"]);
  for (const pan of ALLOWED_TEST_CARDS) assert.deepEqual(ids(pan), []);
  assert.deepEqual(ids(`token=${genJwt()}`), ["jwt"]);
  assert.deepEqual(ids(`Authorization: ${genBearer()}`), ["bearer"]);
  assert.deepEqual(ids(`Authorization: ${genBearer().toLowerCase()}`), ["bearer"]);
  assert.deepEqual(ids(pemHeader("PRIVATE KEY")), ["pem"]);
  assert.deepEqual(ids(pemHeader("RSA PRIVATE KEY")), ["pem"]);
  assert.deepEqual(ids(pemHeader("CERTIFICATE")), ["pem"]);
  assert.deepEqual(ids(pemHeader("PUBLIC KEY")), []);
});

test("ordinary prose, versions and dates are not flagged", () => {
  const prose = [
    "Budsjettet for 2026 viser 12 345 kr i måneden og 1 234 567,89 kr totalt.",
    "Version 1.2.3, released 2026-12-06T17:15:00Z; build 20261206 took 42 s.",
    "Renten er 4,5 % og avdraget er 8 000 kr; se kapittel 4.2.1.",
    "Commit abc1234def and sha256 deadbeef are referenced here.",
  ].join("\n");
  assert.deepEqual(detectPatterns(prose), []);
});

test("emails: allowlisted domains and addresses pass, others are flagged (repo only)", () => {
  const ok =
    "someone@example.com a@b.example.org x@test.invalid y@app.test z@host.localhost " +
    "noreply@github.com noreply@anthropic.com 123+bot@users.noreply.github.com";
  assert.deepEqual(ids(ok), []);
  const real = ["q.vettestad", "zebrafjord-mail.no"].join("@");
  const found = detectPatterns(`mail ${real}`);
  assert.deepEqual(
    found.map((f) => f.id),
    ["email"],
  );
  assert.ok(!found[0].redacted.includes("vettestad"));
  assert.deepEqual(ids(`mail ${real}`, "prompt"), []);
});

test("IPv4: documentation, loopback and special addresses pass; others are flagged", () => {
  const ok =
    "127.0.0.1 127.1.2.3 0.0.0.0 255.255.255.255 192.0.2.10 198.51.100.7 203.0.113.9 1.2.3.4.5 300.1.1.1";
  assert.deepEqual(ids(ok), []);
  const ip = [10, 20, 30, 40].join(".");
  assert.deepEqual(ids(`host ${ip}:8080`), ["ipv4"]);
  assert.deepEqual(ids(`host ${ip}`, "prompt"), []);
});

test("tailnet host and cloud OCID are flagged (repo only)", () => {
  const host = "box-1.tail" + "abcd" + ".ts" + ".net";
  assert.deepEqual(ids(`ssh ${host}`), ["tailnet-host"]);
  const ocid = "ocid1" + ".instance.oc1.eu-amsterdam-1." + "a".repeat(20);
  assert.ok(ids(ocid).includes("cloud-ocid"));
  assert.deepEqual(ids(`ssh ${host}`, "prompt"), []);
});

test("line and column are 1-based", () => {
  const [f] = detectPatterns(`first line\n  ${genJwt()}`);
  assert.equal(f.line, 2);
  assert.equal(f.column, 3);
});
