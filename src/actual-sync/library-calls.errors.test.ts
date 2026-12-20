// T057 Library calls: failures of the library (src/actual-sync/SPEC.md § The client › Library calls, "Errors";
// acceptance criteria B6 and B7), with a stand-in library in memory. `open` is tested at each of its steps
// that can fail. The helper `resultAt` also checks that no result holds a marker.
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  ALL_SITES,
  CODES,
  FAILING,
  gives,
  libraryError,
  LATER_SITES,
  MARK,
  OPENED,
  rejects,
  resultAt,
  session,
  START,
} from "../../tests/helpers/library-calls.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { failure, success } from "../../tests/helpers/library.js";

/** Errors that say nothing the app knows. Some are names that every JavaScript object has. */
const UNKNOWN: readonly (readonly [string, unknown])[] = [
  ["an unknown code", libraryError("invented-code")],
  ["a code in other letters", libraryError("Network-Failure")],
  ["the code constructor", libraryError("constructor")],
  ["the code toString", libraryError("toString")],
  ["the code __proto__", libraryError("__proto__")],
  ["an empty code", libraryError("")],
  ["a code that is a number", libraryError(401)],
  ["a code that is null", libraryError(null)],
  ["a code that is a list", libraryError(["network-failure"])],
  ["no code", new Error("network-failure")],
  ["no code, but a reason", Object.assign(new Error("x"), { reason: "unauthorized" })],
  ["undefined", undefined],
  ["null", null],
  ["a text", "network-failure"],
];

describe("B6 the kind of a failure comes from its code", () => {
  for (const site of ALL_SITES)
    for (const [how, fails] of FAILING) {
      it(`${site.name}: every code in the table, when the library ${how}`, async () => {
        for (const [code, kind] of CODES)
          expect(await resultAt(site, fails(libraryError(code))), code).toStrictEqual(
            failure(kind),
          );
      });

      it(`${site.name}: anything else gives failed, when the library ${how}`, async () => {
        for (const [what, error] of UNKNOWN)
          expect(await resultAt(site, fails(error)), what).toStrictEqual(failure("failed"));
      });
    }

  it("an error that is not an Error object counts by its code too", async () => {
    for (const site of ALL_SITES)
      expect(await resultAt(site, rejects({ code: "token-expired" })), site.name).toStrictEqual(
        failure("unauthorized"),
      );
  });
});

describe("B6 nothing of an error but its kind is in a result", () => {
  /** An error with markers everywhere but in a known code. */
  const marked = (code: string) =>
    Object.assign(new Error(`${MARK}-message`, { cause: new Error(`${MARK}-cause`) }), {
      code,
      reason: `${MARK}-reason`,
      meta: { path: `${MARK}-path` },
    });

  for (const site of ALL_SITES)
    it(`${site.name}: markers in the message, the code and other fields`, async () => {
      for (const [, fails] of FAILING) {
        expect(await resultAt(site, fails(marked(`${MARK}-code`)))).toStrictEqual(
          failure("failed"),
        );
        expect(await resultAt(site, fails(marked("network-failure")))).toStrictEqual(
          failure("unreachable"),
        );
        expect(await resultAt(site, fails(`${MARK}-text`))).toStrictEqual(failure("failed"));
      }
    });
});

describe("B7 after the replaced fetch has refused something", () => {
  for (const [refused, kind] of [
    ["redirect", "redirected"],
    ["address", "failed"],
  ] as const) {
    for (const site of ALL_SITES)
      it(`a refused ${refused}: ${site.name} that fails gives ${kind}, whatever its code`, async () => {
        for (const [, fails] of FAILING)
          for (const error of [
            ...CODES.map(([code]) => libraryError(code)),
            ...UNKNOWN.map(([, unknown]) => unknown),
          ])
            expect(await resultAt(site, fails(error), refused)).toStrictEqual(failure(kind));
      });

    it(`a refused ${refused}: a call that succeeds gives its value`, async () => {
      for (const { name, method, make, normal } of LATER_SITES) {
        const s = session();
        expect(await s.client.open(START)).toStrictEqual(OPENED);
        s.refuse(refused);
        expect(await make(s.client), `${name} (${method})`).toStrictEqual(normal);
      }
    });

    it(`a refused ${refused}: open succeeds when its steps do, also without a server version`, async () => {
      const s = session();
      s.refuse(refused);
      expect(await s.client.open(START)).toStrictEqual(OPENED);
      const other = session({ getServerVersion: rejects(libraryError("network-failure")) });
      other.refuse(refused);
      expect(await other.client.open(START)).toStrictEqual(success({ serverVersion: null }));
    });
  }

  it("a refusal counts from the moment it happens, also in the middle of the failing call", async () => {
    const s = session();
    expect(await s.client.open(START)).toStrictEqual(OPENED);
    s.answer({ sync: rejects(libraryError("network-failure")) });
    expect(await s.client.sync()).toStrictEqual(failure("unreachable"));
    s.answer({
      sync: () => {
        s.refuse("redirect");
        return Promise.reject(libraryError("network-failure"));
      },
    });
    expect(await s.client.sync()).toStrictEqual(failure("redirected"));
    s.answer({ sync: gives(undefined) });
    expect(await s.client.sync()).toStrictEqual(success(null));
  });
});
