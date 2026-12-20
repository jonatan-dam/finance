// The replacement for the global `fetch` in the library's process (SPEC.md § The client › Library calls, "The
// replaced fetch"). The library follows redirects to any host and still sends the API key, so this reaches only the
// configured server and follows no redirect.

export type GuardedFetch = {
  readonly fetch: typeof globalThis.fetch;
  /** What was refused first in this process; null when nothing was. */
  refused(): "redirect" | "address" | null;
};

const REDIRECTS: ReadonlySet<number> = new Set([301, 302, 303, 307, 308]);

/** The texts are fixed: no address, header or status. */
const REFUSALS = {
  redirect: "refused: the server answered with a redirect",
  address: "refused: the address is not on the configured server",
} as const;

/** Wraps `realFetch` so that it reaches only the origin of `serverUrl` and follows no redirect. */
export function guardFetch(serverUrl: string, realFetch: typeof globalThis.fetch): GuardedFetch {
  const server = new URL(serverUrl);
  let first: ReturnType<GuardedFetch["refused"]> = null;

  const refuse = (what: keyof typeof REFUSALS): TypeError => {
    first ??= what;
    return new TypeError(REFUSALS[what]);
  };

  return {
    fetch: async (input, init) => {
      // One Request, so that the address that is checked is the one that is used.
      const request = new Request(input, init);
      const address = new URL(request.url);
      // Not `origin`: a blob: address has the origin of the address inside it.
      if (address.protocol !== server.protocol || address.host !== server.host)
        throw refuse("address");

      const answer = await realFetch(request, { redirect: "manual" });
      // Node.js gives the real status. The type is for a version that hides it, as browsers do.
      if (REDIRECTS.has(answer.status) || answer.type === "opaqueredirect")
        throw refuse("redirect");
      return answer;
    },
    refused: () => first,
  };
}
