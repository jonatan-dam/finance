// T058 Library calls: the real library through `createActualClient`, within all limits of § Library process,
// against a server on localhost that accepts the key, lists one invented budget and hands out its file
// (src/actual-sync/SPEC.md § The client › Library calls, "Opening" and "Errors"; acceptance criterion B14). A test
// program has made that file with the library, without a server; it is started with `libraryStarter` and may read
// the `readable` of `actualLibraryProgram()` plus its own directory. The zip of the budget file is written by a
// test helper, uncompressed, with the checksum from node:zlib. Each test has its own generous time limit.
import { join } from "node:path";
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  type BudgetFiles,
  type BudgetServer,
  budgetFileProgram,
  budgetFilesIn,
  clockMerkle,
  FILE_ID,
  GENEROUS_MS,
  installBudgetServerCleanup,
  STEP_MS,
  startBudgetServer,
  storedZip,
  withUnknownOldMigration,
} from "../../tests/helpers/actual-real.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  clientOptions,
  expectOnlyLock,
  failure,
  installLibraryCleanup,
  realClient,
  runFolder,
  success,
} from "../../tests/helpers/library.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { makePlace, type Place } from "../../tests/helpers/work-folder.js";
import { createActualClient } from "./index.js";

installLibraryCleanup();
installBudgetServerCleanup();

/** Lets the test program make an invented budget in the work folder, and gives its files. */
async function makeBudgetFile(place: Place): Promise<BudgetFiles> {
  const maker = realClient(place, budgetFileProgram(place), { stepTimeoutMs: STEP_MS });
  expect(await maker.open()).toStrictEqual(success({ serverVersion: null }));
  try {
    return budgetFilesIn(runFolder(place));
  } finally {
    await maker.close();
  }
}

/** A server that accepts the client's invented key and hands out this database as the budget's file. */
function serve(place: Place, db: Buffer, metadata: Buffer, merkle: string): Promise<BudgetServer> {
  const { apiKey, budgetId } = clientOptions(place);
  const zip = storedZip([
    { name: "db.sqlite", data: db },
    { name: "metadata.json", data: metadata },
  ]);
  return startBudgetServer({ apiKey, budgetId, zip, merkle });
}

/** Opens with the real client, closes, and gives the result of `open`; afterwards only the lock is left. */
async function openAndClose(place: Place, serverUrl: string): Promise<unknown> {
  const client = createActualClient(clientOptions(place, { serverUrl, stepTimeoutMs: STEP_MS }));
  try {
    return await client.open();
  } finally {
    await client.close();
    expectOnlyLock(place);
  }
}

/** The server handed out the budget's file, to a request with the client's key. */
function expectHandedOut(place: Place, server: BudgetServer): void {
  const { apiKey } = clientOptions(place);
  const downloads = server.got.filter(
    ({ method, path }) => method === "GET" && path.split("?")[0] === "/sync/download-user-file",
  );
  expect(downloads.length).toBeGreaterThan(0);
  for (const { headers } of downloads) {
    expect(headers["x-actual-token"]).toBe(apiKey);
    expect(headers["x-actual-file-id"]).toBe(FILE_ID);
  }
}

describe("B14 the real library downloads an invented budget file from a server on localhost", () => {
  it(
    "a file whose migrations include an unknown one older than the library's cutoff gives incompatible",
    async () => {
      const place = makePlace();
      const { db, metadata } = await makeBudgetFile(place);
      const scratch = join(place.root, "budget-copy");
      const unfit = withUnknownOldMigration(db, scratch);
      const server = await serve(place, unfit, metadata, clockMerkle(unfit, scratch));
      expect(await openAndClose(place, server.origin)).toStrictEqual(failure("incompatible"));
      expectHandedOut(place, server);
    },
    GENEROUS_MS,
  );

  it(
    "the same file without that change gives neither incompatible nor invalid-response",
    async () => {
      const place = makePlace();
      const { db, metadata } = await makeBudgetFile(place);
      const scratch = join(place.root, "budget-copy");
      const server = await serve(place, db, metadata, clockMerkle(db, scratch));
      const result = await openAndClose(place, server.origin);
      expect(result).not.toStrictEqual(failure("incompatible"));
      expect(result).not.toStrictEqual(failure("invalid-response"));
      expect(result).toHaveProperty("ok");
      expectHandedOut(place, server);
    },
    GENEROUS_MS,
  );
});
