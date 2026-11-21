/** Error with a stable code and an optional hint, written for an agent that has to self-correct. */
export class KontorError extends Error {
  readonly code: string;
  readonly hint?: string;
  constructor(code: string, message: string, hint?: string) {
    super(message);
    this.name = "KontorError";
    this.code = code;
    if (hint) this.hint = hint;
  }
}

/** Format a list of candidates for "not found" messages without flooding the context. */
export function listSome(items: readonly string[], max = 30): string {
  if (items.length === 0) return "(none)";
  const shown = items.slice(0, max).join(", ");
  return items.length > max ? `${shown}, … (+${items.length - max} more)` : shown;
}
