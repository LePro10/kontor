/**
 * Workspace root with path traversal protection. Every path an agent passes (files, outputs, image
 * sources inside operations) goes through one resolver; nothing outside the root is read or written.
 */
import { existsSync, realpathSync } from "node:fs";
import { dirname, isAbsolute, relative, resolve, sep } from "node:path";
import { KontorError } from "@kontor/core";

function inside(root: string, abs: string): boolean {
  const rel = relative(root, abs);
  return rel === "" || (!rel.startsWith("..") && !isAbsolute(rel));
}

/** Real path of the nearest existing ancestor (symlinks resolved), plus the part that does not exist yet. */
function realish(abs: string): string {
  let head = abs;
  const tail: string[] = [];
  while (!existsSync(head)) {
    const parent = dirname(head);
    if (parent === head) break;
    tail.unshift(head.slice(parent.length + (parent.endsWith(sep) ? 0 : 1)));
    head = parent;
  }
  const real = existsSync(head) ? realpathSync(head) : head;
  return tail.length ? resolve(real, ...tail) : real;
}

export class Workspace {
  /** Real, absolute path of the root. */
  readonly root: string;

  constructor(root: string) {
    const abs = resolve(root);
    if (!existsSync(abs)) throw new KontorError("workspace_missing", `workspace root does not exist: ${abs}`, "Create the directory or pass another root.");
    this.root = realpathSync(abs);
  }

  /**
   * Resolve a path given by the agent (relative to the root, or absolute inside it).
   * Throws `path_outside_workspace` for anything that leaves the root, also through symlinks.
   */
  resolve(path: string): string {
    if (typeof path !== "string" || !path.trim()) throw new KontorError("invalid_path", "empty path", "Pass a path relative to the workspace root, e.g. decks/review.pptx.");
    if (path.includes("\0")) throw new KontorError("invalid_path", "path contains a NUL byte");
    const abs = isAbsolute(path) ? resolve(path) : resolve(this.root, path);
    if (!inside(this.root, abs) || !inside(this.root, realish(abs))) {
      throw new KontorError("path_outside_workspace", `path is outside the workspace: ${path}`, "Use a path relative to the workspace root; .. and absolute paths outside it are refused.");
    }
    return abs;
  }

  /** Path relative to the root, for responses (never leaks the absolute layout). */
  rel(abs: string): string {
    return relative(this.root, abs).split(sep).join("/") || ".";
  }
}

/** Keys whose string values operations read as local files (pictures). */
const FILE_KEYS = new Set(["src", "image"]);
/** Exactly the data: URI form the loaders accept (case-sensitive, with a comma); everything else is read as a path. */
const DATA_URI = /^data:[^;,]*(;base64)?,/s;
/** Safety net: strings that look like picture files are checked under any key. */
const IMAGE_FILE = /\.(png|jpe?g|gif|svg|webp|bmp|tiff?|emf|wmf)$/i;

/**
 * Check every local file reference inside a batch of operations: values of `src` / `image` at any
 * depth (also inside arrays) and any string that ends in a picture extension. Throws for a path
 * outside the workspace; data: URIs pass.
 */
export function checkOpPaths(ops: readonly unknown[], ws: Workspace): void {
  const visit = (value: unknown, key: string | undefined): void => {
    if (typeof value === "string") {
      if (DATA_URI.test(value)) return;
      if ((key && FILE_KEYS.has(key)) || IMAGE_FILE.test(value.trim())) ws.resolve(value);
      return;
    }
    if (Array.isArray(value)) {
      for (const v of value) visit(v, key);
      return;
    }
    if (value && typeof value === "object") for (const [k, v] of Object.entries(value)) visit(v, k);
  };
  for (const op of ops) visit(op, undefined);
}
