// Types of src/store § Withholding tables (T009). Exported through src/store/index.ts.

/** Pinned description of one income year's table file; the caller fills every field from facts `tax.text_tables.<year>.*`. */
export type PinnedTablesSource = {
  readonly year: number;
  /** Direct download URL of the zip (`https:`). */
  readonly url: string;
  /** SHA-256 of the zip, 64 lowercase hex digits. */
  readonly zipSha256: string;
  /** Exact size of the zip in bytes; also the download cap. */
  readonly zipBytes: number;
  /** Name of the single entry in the zip. */
  readonly entryName: string;
  /** SHA-256 of the entry's uncompressed bytes, 64 lowercase hex digits. */
  readonly entrySha256: string;
  /** Exact uncompressed size of the entry in bytes; also the inflate cap. */
  readonly entryBytes: number;
};

/** The subset of the global `fetch` that the store uses; injected so tests never touch the network. */
export type FetchLike = (
  url: string,
  init: {
    readonly method: "GET";
    readonly redirect: "manual";
    readonly signal: AbortSignal;
    readonly headers: Readonly<Record<string, string>>;
  },
) => Promise<Response>;

/** Network settings for one fetch; the caller (a later CLI task) chooses the values. */
export type FetchTablesOptions = {
  readonly fetch: FetchLike;
  /** Whole fetch, all redirects and the body included; a positive safe integer. */
  readonly timeoutMs: number;
  /** Redirects followed at most; a non-negative safe integer. */
  readonly maxRedirects: number;
};

/** Which file a size or checksum error is about. */
export type TablesPart = "zip" | "entry";

/** Data-dependent failures; none of them is retried or replaced by a fallback. */
export type TablesError =
  | { readonly kind: "invalid-source"; readonly field: keyof PinnedTablesSource }
  | { readonly kind: "invalid-dir" }
  | { readonly kind: "missing"; readonly year: number; readonly path: string }
  | { readonly kind: "unreadable"; readonly year: number; readonly path: string }
  | {
      readonly kind: "size-mismatch";
      readonly year: number;
      readonly part: TablesPart;
      readonly expected: number;
      readonly actual: number;
    }
  | {
      readonly kind: "checksum-mismatch";
      readonly year: number;
      readonly part: TablesPart;
      readonly expected: string;
      readonly actual: string;
    }
  | {
      readonly kind: "bad-zip";
      readonly year: number;
      readonly reason:
        | "no-end-record"
        | "entry-count"
        | "entry-name"
        | "method"
        | "encrypted"
        | "zip64"
        | "inflate";
    }
  | { readonly kind: "http-status"; readonly year: number; readonly status: number }
  | {
      readonly kind: "redirect-refused";
      readonly year: number;
      readonly reason: "no-location" | "scheme" | "host" | "too-many";
    }
  | { readonly kind: "network"; readonly year: number }
  | { readonly kind: "timeout"; readonly year: number }
  | { readonly kind: "write-failed"; readonly year: number; readonly path: string };

/** Result of the table functions. */
export type TablesResult<T> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly error: TablesError };
