// T067 ingest schedule: wiring errors (src/ingest/SPEC.md § When a fetch is due, "Input that cannot be read",
// and § Which dates; acceptance criterion F27). Every bad value is synthetic and easy to find in a message.
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  consentWith,
  endlessConsent,
  expectRangeError,
  fetchAt,
  lastAt,
  rulesWith,
  SCHEDULE,
  WINDOW_RULES,
  winter,
} from "../../tests/helpers/schedule.js";
import { decideFetch, fetchWindow, type ScheduleRules } from "./index.js";

const NOW = winter("2026-03-10", "16:00");
const CONSENT_ID = "consent-marker-q7x";

/**
 * decideFetch throws a RangeError that names `name` and holds none of `values` nor the consent id: with a
 * valid consent, and also when a rule would skip the account (no consent, expired, clock, paused).
 */
function refuses(rules: ScheduleRules, now: Date, name: string, values: readonly string[]): void {
  const consent = { ...endlessConsent(), id: CONSENT_ID };
  const expired = consentWith({ id: CONSENT_ID, validUntil: new Date(0) });
  const ahead = lastAt("2999-01-01", "06:00");
  const paused = lastAt("2026-03-10", "06:00", 1, { pausedUntil: "2999-01-01T00:00:00.000Z" });
  const hidden = [CONSENT_ID, ...values];
  expectRangeError(() => decideFetch(null, consent, rules, now), name, hidden);
  expectRangeError(() => decideFetch(null, null, rules, now), name, hidden);
  expectRangeError(() => decideFetch(null, expired, rules, now), name, hidden);
  expectRangeError(() => decideFetch(ahead, consent, rules, now), name, hidden);
  expectRangeError(() => decideFetch(paused, consent, rules, now), name, hidden);
}

describe("F27 decideFetch throws RangeError for wiring errors, also when the consent is null", () => {
  it("now is an invalid Date", () => {
    refuses(SCHEDULE, new Date(Number.NaN), "now", []);
  });

  for (const { name, now, timezone } of [
    { name: "1969, one second before", now: "1969-12-31T22:59:59Z", timezone: "Europe/Oslo" },
    {
      name: "1969 in New York, 1970 in UTC",
      now: "1970-01-01T00:00:00Z",
      timezone: "America/New_York",
    },
    { name: "10000, in its first second", now: "9999-12-31T23:00:00Z", timezone: "Europe/Oslo" },
    { name: "1971 before our era", now: "-001970-06-01T00:00:00Z", timezone: "Europe/Oslo" },
  ]) {
    it(`now is outside the local years 1970 to 9999: ${name}`, () => {
      const at = new Date(now);
      refuses(rulesWith({ timezone }), at, "now", [at.toISOString(), String(at.getTime())]);
    });
  }

  it("the first and the last minute of the local years 1970 to 9999 are accepted", () => {
    const at = (now: string) => decideFetch(null, endlessConsent(), SCHEDULE, new Date(now));
    expect(at("1969-12-31T23:00:00Z")).toStrictEqual(fetchAt("1970-01-01", "00:00"));
    expect(at("9999-12-31T22:59:59Z")).toStrictEqual(fetchAt("9999-12-31", "23:59"));
  });

  for (const timezone of ["", "Marker/Zone-q7x", "Europe/Oslo-q7x"]) {
    it(`a time zone the runtime does not accept: ${JSON.stringify(timezone)}`, () => {
      refuses(rulesWith({ timezone }), NOW, "timezone", timezone === "" ? [] : [timezone, "q7x"]);
    });
  }

  it("times that are empty", () => {
    refuses(rulesWith({ times: [] }), NOW, "times", []);
  });

  for (const bad of [
    "",
    "7:41",
    "0741",
    "07.41",
    "07:4",
    "07:41:52",
    "24:00",
    "31:07",
    "07:60",
    "-7:41",
    " 07:41",
    "07:41 ",
    "07:41\n",
    "٠٧:٤١",
    "marker-q7x",
  ]) {
    it(`times with ${JSON.stringify(bad)}, alone, first or last`, () => {
      // "24:00" is left out of the message check: a fixed text on the allowed range could hold it.
      const values = bad === "" || bad === "24:00" ? [] : [bad];
      refuses(rulesWith({ times: [bad] }), NOW, "times", values);
      refuses(rulesWith({ times: [bad, "23:57"] }), NOW, "times", [...values, "23:57"]);
      refuses(rulesWith({ times: ["00:03", bad] }), NOW, "times", [...values, "00:03"]);
    });
  }

  for (const times of [
    ["16:07", "06:07"],
    ["06:07", "06:07"],
    ["06:07", "16:07", "11:07"],
  ]) {
    it(`times that are not strictly ascending: ${times.join(", ")}`, () => {
      refuses(rulesWith({ times }), NOW, "times", times);
    });
  }

  it("the first and the last minute of a day are accepted as times", () => {
    const rules = rulesWith({ times: ["00:00", "23:59"] });
    expect(decideFetch(null, consentWith(), rules, NOW)).toStrictEqual(
      fetchAt("2026-03-10", "16:00"),
    );
  });

  for (const maxPerDay of [
    0,
    -7391,
    7391.5,
    Number.NaN,
    Number.POSITIVE_INFINITY,
    Number.MAX_SAFE_INTEGER + 1,
  ]) {
    it(`maxPerDay ${String(maxPerDay)}`, () => {
      const text = String(maxPerDay);
      refuses(rulesWith({ maxPerDay }), NOW, "maxPerDay", /\d{4}/.test(text) ? [text] : []);
    });
  }

  it("maxPerDay 1 and the largest safe integer are accepted", () => {
    for (const maxPerDay of [1, Number.MAX_SAFE_INTEGER])
      expect(decideFetch(null, consentWith(), rulesWith({ maxPerDay }), NOW)).toStrictEqual(
        fetchAt("2026-03-10", "16:00"),
      );
  });
});

describe("F27 fetchWindow throws RangeError for arguments that are not valid", () => {
  const TODAY = "2026-03-10";

  for (const bad of [
    "",
    "2026-02-30",
    "2027-02-29",
    "2026-13-07",
    "2026-00-07",
    "2026-07-00",
    "2026-7-31",
    "20260731",
    "2026-07-31T00:00:00Z",
    "2026-07-31\n",
    "marker-q7x",
  ]) {
    const values = bad === "" ? [] : [bad];
    it(`today is ${JSON.stringify(bad)}`, () => {
      expectRangeError(() => fetchWindow(null, bad, WINDOW_RULES), "today", values);
      expectRangeError(() => fetchWindow(TODAY, bad, WINDOW_RULES), "today", [...values, TODAY]);
    });

    it(`importedTo is ${JSON.stringify(bad)}`, () => {
      const hidden = [...values, TODAY];
      expectRangeError(() => fetchWindow(bad, TODAY, WINDOW_RULES), "importedTo", hidden);
    });
  }

  const notWhole = [-7391, 7391.5, Number.NaN, Number.POSITIVE_INFINITY, 2 ** 53];

  for (const overlapDays of [-1, ...notWhole]) {
    it(`overlapDays ${String(overlapDays)}, whether it is used or not`, () => {
      const rules = { ...WINDOW_RULES, overlapDays };
      const text = String(overlapDays);
      const values = /\d{4}/.test(text) ? [text] : [];
      expectRangeError(() => fetchWindow(TODAY, TODAY, rules), "overlapDays", values);
      expectRangeError(() => fetchWindow(null, TODAY, rules), "overlapDays", values);
    });
  }

  for (const firstFetchDays of [0, ...notWhole]) {
    it(`firstFetchDays ${String(firstFetchDays)}, whether it is used or not`, () => {
      const rules = { ...WINDOW_RULES, firstFetchDays };
      const text = String(firstFetchDays);
      const values = /\d{4}/.test(text) ? [text] : [];
      expectRangeError(() => fetchWindow(null, TODAY, rules), "firstFetchDays", values);
      expectRangeError(() => fetchWindow(TODAY, TODAY, rules), "firstFetchDays", values);
    });
  }

  it("a start before the year 0000: one day too many, and the largest safe integer", () => {
    for (const days of [2, Number.MAX_SAFE_INTEGER]) {
      const hidden = ["0000-01-02", String(Number.MAX_SAFE_INTEGER)];
      const byFirst = { ...WINDOW_RULES, firstFetchDays: days };
      const byOverlap = { ...WINDOW_RULES, overlapDays: days };
      expectRangeError(() => fetchWindow(null, "0000-01-02", byFirst), null, hidden);
      expectRangeError(() => fetchWindow("0000-01-02", "0000-01-02", byOverlap), null, hidden);
    }
  });
});
