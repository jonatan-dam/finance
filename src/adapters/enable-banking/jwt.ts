// Request token (SPEC.md § Request signing): an RS256 JWT signed by the injected Signer. The token is
// returned to the caller only; it is never stored, logged or put into an error.

import type { EbOptions, Signer } from "./types.js";

/** Milliseconds per second: the JWT NumericDate is whole seconds (RFC 7519); a unit, not a limit. */
const MS_PER_SECOND = 1000;

function base64url(bytes: Uint8Array): string {
  return Buffer.from(bytes).toString("base64url");
}

function utf8(text: string): Uint8Array {
  return new Uint8Array(Buffer.from(text, "utf8"));
}

/** A compact JWT with the SPEC's header and claims, in the SPEC's key order. */
export async function makeToken(signer: Signer, options: EbOptions, now: Date): Promise<string> {
  const iat = Math.floor(now.getTime() / MS_PER_SECOND);
  const header = JSON.stringify({ alg: "RS256", typ: "JWT", kid: signer.keyId });
  const claims = JSON.stringify({
    iss: options.jwtIssuer,
    aud: options.jwtAudience,
    iat,
    exp: iat + options.jwtLifetimeSeconds,
  });
  const signingInput = `${base64url(utf8(header))}.${base64url(utf8(claims))}`;
  const signature = await signer.sign(utf8(signingInput));
  return `${signingInput}.${base64url(signature)}`;
}
