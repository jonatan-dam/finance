// Public types of src/secret-refs (SPEC.md § Resolving references, T032).
import type { MoneyResult } from "../core/index.js";

/** Why the secrets directory cannot be used. Carries no path. */
export type SecretsDirError = {
  readonly kind:
    | "not-configured"
    | "dir-invalid"
    | "dir-not-found"
    | "dir-unreadable"
    | "dir-in-repository"
    | "dir-permissions";
};

/** Why one secret cannot be used. `name` comes from a valid reference; it is never the value. */
export type SecretError =
  | { readonly kind: "invalid-ref" }
  | {
      readonly kind:
        | "missing"
        | "unreadable"
        | "permissions"
        | "too-large"
        | "invalid-text"
        | "empty"
        | "invalid-path"
        | "invalid-key";
      readonly name: string;
    };

/** Reads secrets from one directory. Every call reads the file again; nothing is cached. */
export type Secrets = {
  /** The secret as text, without one trailing line break. */
  text(ref: string): MoneyResult<string, SecretError>;
  /** A secret that is an absolute path with no `..` segment. */
  path(ref: string): MoneyResult<string, SecretError>;
  /** A secret that is a key of exactly `bytes` bytes, written as hex digits. */
  key(ref: string, bytes: number): MoneyResult<Uint8Array, SecretError>;
};
