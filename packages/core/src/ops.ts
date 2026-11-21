/**
 * Operation contract: every change an agent can make is a named operation with a zod schema.
 * `execute()` validates, applies and (if the document supports snapshots) rolls back on failure.
 */
import { z } from "zod";
import { KontorError, listSome } from "./errors.js";

export interface OpContext<D> {
  doc: D;
  /** Index of the running operation within the batch. */
  index: number;
  warn(message: string): void;
}

export interface OpDef<D, S extends z.ZodType = z.ZodType> {
  name: string;
  description: string;
  schema: S;
  apply(ctx: OpContext<D>, args: z.output<S>): unknown;
}

export function defineOp<D, S extends z.ZodType>(def: OpDef<D, S>): OpDef<D, S> {
  return def;
}

export interface OpWarning {
  index: number;
  op: string;
  message: string;
}

export interface OpResult {
  index: number;
  op: string;
  result?: unknown;
}

export interface OpFailure {
  index: number;
  op: string;
  code: string;
  message: string;
  hint?: string;
}

export interface ExecuteResult {
  ok: boolean;
  results: OpResult[];
  warnings: OpWarning[];
  /** Present when ok is false. With `atomic` (default) nothing was changed. */
  error?: OpFailure;
}

export interface ExecuteOptions {
  /** Roll the whole batch back when one operation fails (needs snapshot/restore on the document). Default true. */
  atomic?: boolean;
}

/** Documents that can cheaply snapshot themselves get all-or-nothing batches. */
export interface Transactional {
  snapshot(): unknown;
  restore(snapshot: unknown): void;
}

function isTransactional(doc: unknown): doc is Transactional {
  return !!doc && typeof (doc as Transactional).snapshot === "function" && typeof (doc as Transactional).restore === "function";
}

/* eslint-disable @typescript-eslint/no-explicit-any */
function unwrap(schema: any): any {
  let s = schema;
  while (s?.def && (s.def.type === "optional" || s.def.type === "default" || s.def.type === "nullable") && s.def.innerType) s = s.def.innerType;
  return s;
}

/** The sub-schema an issue path points at (objects, arrays, records), or undefined. */
function schemaAt(schema: unknown, path: readonly PropertyKey[]): any {
  let s: any = schema;
  for (const key of path) {
    const def = unwrap(s)?.def;
    if (!def) return undefined;
    if (def.type === "object") s = def.shape?.[key as string];
    else if (def.type === "array") s = def.element;
    else if (def.type === "record") s = def.valueType;
    else return undefined;
  }
  return s;
}

/**
 * "fill: Invalid input" tells an agent nothing. Where zod cannot say what it wanted (unions),
 * the description of the schema at that path is appended as the expectation.
 */
function formatIssues(error: z.ZodError, schema?: unknown): string {
  return error.issues
    .map((i) => {
      const path = i.path.length ? i.path.map(String).join(".") : "(args)";
      let message = i.message;
      if (i.code === "invalid_union" && schema) {
        const at = schemaAt(schema, i.path);
        const description: string | undefined = at?.description ?? unwrap(at)?.description;
        if (description) message += ` - expected ${description}`;
      }
      return `${path}: ${message}`;
    })
    .join("; ");
}

export class OpRegistry<D> {
  private ops = new Map<string, OpDef<D, any>>();

  register(...defs: OpDef<D, any>[]): this {
    for (const d of defs) {
      if (this.ops.has(d.name)) throw new Error(`Operation ${d.name} is already registered`);
      this.ops.set(d.name, d);
    }
    return this;
  }

  get(name: string): OpDef<D, any> | undefined {
    return this.ops.get(name);
  }

  names(): string[] {
    return [...this.ops.keys()];
  }

  list(): OpDef<D, any>[] {
    return [...this.ops.values()];
  }

  /** Machine-readable catalogue (name, description, JSON Schema of the arguments) for tool definitions. */
  describe(): { op: string; description: string; args: unknown }[] {
    return this.list().map((d) => ({ op: d.name, description: d.description, args: z.toJSONSchema(d.schema, { io: "input", unrepresentable: "any" }) }));
  }

  /** zod schema for one operation object `{ op: "<name>", ...args }` - handy for wrapping execute() as a tool. */
  operationSchema(): z.ZodType {
    return z.looseObject({ op: z.enum(this.names() as [string, ...string[]]) }).describe("One Kontor operation: { op, ...args }");
  }
}

/**
 * Apply operations in order. Each operation is `{ op: "name", ...args }`.
 * Never throws for operation failures: the result carries a precise, agent-readable error.
 */
export function execute<D>(doc: D, ops: readonly unknown[], registry: OpRegistry<D>, options: ExecuteOptions = {}): ExecuteResult {
  const atomic = options.atomic ?? true;
  const results: OpResult[] = [];
  const warnings: OpWarning[] = [];
  const snapshot = atomic && isTransactional(doc) ? doc.snapshot() : undefined;

  const fail = (index: number, op: string, code: string, message: string, hint?: string): ExecuteResult => {
    if (snapshot !== undefined) (doc as Transactional).restore(snapshot);
    const error: OpFailure = { index, op, code, message: `op[${index}] ${op}: ${message}` };
    if (hint) error.hint = hint;
    if (snapshot !== undefined && index > 0) error.hint = `${hint ? hint + " " : ""}The batch was rolled back; no operation was applied.`;
    return { ok: false, results: snapshot !== undefined ? [] : results, warnings, error };
  };

  if (!Array.isArray(ops)) return fail(0, "(batch)", "invalid_batch", "operations must be an array of { op, ...args } objects");

  for (let index = 0; index < ops.length; index++) {
    const raw = ops[index];
    if (!raw || typeof raw !== "object" || typeof (raw as { op?: unknown }).op !== "string") {
      return fail(index, "(unknown)", "invalid_op", 'each operation needs a string "op" field', `Known ops: ${listSome(registry.names(), 80)}`);
    }
    const { op, ...args } = raw as { op: string } & Record<string, unknown>;
    const def = registry.get(op);
    if (!def) return fail(index, op, "unknown_op", `unknown operation "${op}"`, `Known ops: ${listSome(registry.names(), 80)}`);
    const parsed = def.schema.safeParse(args);
    if (!parsed.success) return fail(index, op, "invalid_args", formatIssues(parsed.error, def.schema));
    try {
      const result = def.apply({ doc, index, warn: (message) => warnings.push({ index, op, message }) }, parsed.data);
      results.push(result === undefined ? { index, op } : { index, op, result });
    } catch (e) {
      if (e instanceof KontorError) return fail(index, op, e.code, e.message, e.hint);
      return fail(index, op, "internal", (e as Error)?.message ?? String(e));
    }
  }
  return { ok: true, results, warnings };
}
