/**
 * Gives an entry stored before a field existed that field, as null. A stored row is served until its time runs
 * out, and by the stale fallback past it, so without this the answer would lack a field the contract has.
 */
export const orNull =
  <T extends object>(fields: { [Field in keyof T]?: null }) =>
  (stored: T): T => ({ ...fields, ...stored });
