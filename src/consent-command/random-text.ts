// Random bytes as a text: `state`, ids and claims (SPEC.md § Give and renew, § Getting an access token).
import type { ConsentCommandIo } from "./types.js";

/** Throws when `randomBytes` gives another number of bytes than was asked for. */
export function randomText(
  io: Pick<ConsentCommandIo, "randomBytes">,
  count: number,
  encoding: "base64url" | "hex",
): string {
  const bytes = io.randomBytes(count);
  if (bytes.length !== count) throw new RangeError("randomBytes gave another number of bytes");
  return Buffer.from(bytes).toString(encoding);
}
