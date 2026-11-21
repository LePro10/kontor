/**
 * Route B building blocks: `execute()` from @kontor/core is synchronous, so each Google file is
 * edited through a session. `open*()` fetches the file once; operations validate, append
 * batchUpdate requests and update a small local mirror; `commit()` sends one batchUpdate.
 */
import { execute, KontorError, type ExecuteOptions, type ExecuteResult, type OpRegistry, type Transactional } from "@kontor/core";

export abstract class BatchSession implements Transactional {
  /** Pending batchUpdate requests, in order. */
  requests: Record<string, unknown>[] = [];

  protected abstract saveMirror(): unknown;
  protected abstract loadMirror(state: unknown): void;

  snapshot(): unknown {
    return { n: this.requests.length, mirror: this.saveMirror() };
  }

  restore(snapshot: unknown): void {
    const s = snapshot as { n: number; mirror: unknown };
    this.requests.length = s.n;
    this.loadMirror(s.mirror);
  }

  /** POST the pending requests as one batchUpdate; returns the replies. */
  protected abstract send(): Promise<unknown[]>;
  /** Fetch the file again and rebuild the mirror. */
  abstract reload(): Promise<void>;
  /** Extra work after a successful send (e.g. persist the Slides ID map). */
  protected async afterSend(): Promise<void> {}
  /** Undo session state that only existed for the rejected batch. */
  protected discard(): void {}

  /**
   * Send the pending requests in one batchUpdate and reload the file. Returns the API replies.
   * If Google rejects the batch, nothing was applied (batchUpdate is atomic): the pending requests
   * are dropped, the file is reloaded and the error is rethrown.
   */
  async commit(): Promise<unknown[]> {
    let replies: unknown[] = [];
    if (this.requests.length) {
      try {
        replies = await this.send();
      } catch (e) {
        this.requests = [];
        this.discard();
        await this.reload().catch(() => undefined);
        throw e;
      }
      this.requests = [];
    }
    await this.afterSend();
    await this.reload();
    return replies;
  }
}

export interface ApplyResult extends ExecuteResult {
  /** batchUpdate replies (only when ok and something was sent). */
  replies?: unknown[];
}

/** Run operations against a session and commit them in one batchUpdate (nothing is sent on failure). */
export async function applyOps<S extends BatchSession>(session: S, ops: readonly unknown[], registry: OpRegistry<S>, options?: ExecuteOptions): Promise<ApplyResult> {
  const before = session.requests.length;
  const result = execute(session, ops, registry, options);
  if (!result.ok) {
    session.requests.length = before;
    return result;
  }
  if (session.requests.length === 0) return result;
  try {
    return { ...result, replies: await session.commit() };
  } catch (e) {
    const err = e as { code?: string; message?: string; hint?: string };
    const error: ApplyResult["error"] = { index: -1, op: "(commit)", code: err.code ?? "google_commit_failed", message: `batchUpdate rejected, nothing was applied: ${err.message ?? String(e)}` };
    error.hint = `${err.hint ? err.hint + " " : ""}The session was reloaded; fix the operations and run them again.`;
    return { ok: false, results: [], warnings: result.warnings, error };
  }
}

// ── small helpers shared by the three editors ──

export interface RgbColor {
  red: number;
  green: number;
  blue: number;
}

export function hexToRgb(hex: string): RgbColor {
  const h = hex.replace(/^#/, "");
  if (!/^[0-9a-fA-F]{6}$/.test(h)) throw new KontorError("invalid_color", `"${hex}" is not a #RRGGBB color`);
  const n = (i: number) => Math.round((parseInt(h.slice(i, i + 2), 16) / 255) * 10000) / 10000;
  return { red: n(0), green: n(2), blue: n(4) };
}

export function rgbToHex(c: Partial<RgbColor> | undefined): string {
  const p = (v: number | undefined) => Math.round((v ?? 0) * 255).toString(16).padStart(2, "0");
  return `#${p(c?.red)}${p(c?.green)}${p(c?.blue)}`.toUpperCase();
}

export const round2 = (n: number): number => Math.round(n * 100) / 100;

export function cut(text: string, max: number): string {
  return text.length > max ? text.slice(0, max) + "…" : text;
}

export const HEX = /^#?[0-9a-fA-F]{6}$/;
