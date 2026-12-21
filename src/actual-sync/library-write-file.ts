// Writing files without fsync (SPEC.md § The client › Library calls, "Writing files without fsync"; ADR 0018).
// Under the permission model of the library's process every fsync is refused, and the library saves its files with
// `flush: true`. `removeFlush` replaces `fs.promises.writeFile` with a version that leaves `flush` out of an options
// object and changes nothing else. This file imports nothing; the program hands it the file system module.

/** The part of `fs.promises` that the program changes. */
export type FilePromises = {
  writeFile(file: unknown, data: unknown, ...rest: unknown[]): Promise<unknown>;
};

/** True when `options` is an object (not null) with an own property `flush`, whatever its value. */
function hasOwnFlush(options: unknown): options is Record<string, unknown> {
  return typeof options === "object" && options !== null && Object.hasOwn(options, "flush");
}

/** A `writeFile` that calls `writeFile` with the same arguments, except that `flush` is left out of an options object. */
export function withoutFlush(writeFile: FilePromises["writeFile"]): FilePromises["writeFile"] {
  // A plain function, not `async`: what `writeFile` returns, its promise included, comes back unchanged.
  return (file, data, ...rest) => {
    const [options, ...after] = rest;
    if (rest.length === 0 || !hasOwnFlush(options)) return writeFile(file, data, ...rest);
    // A new object: the caller's options are never changed, and may be frozen.
    const kept: Record<string, unknown> = { ...options };
    delete kept.flush;
    return writeFile(file, data, kept, ...after);
  };
}

/** Replaces `fs.promises.writeFile` with `withoutFlush` of it. Changes nothing else. */
export function removeFlush(fs: { readonly promises: FilePromises }): void {
  const promises = fs.promises;
  promises.writeFile = withoutFlush(promises.writeFile.bind(promises));
}
