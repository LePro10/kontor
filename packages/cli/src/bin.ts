#!/usr/bin/env node
import { readFileSync } from "node:fs";
import { mainAsync } from "./index.js";

// `kontor describe | head` closes the pipe early; that is not an error.
process.stdout.on("error", (e: NodeJS.ErrnoException) => {
  if (e.code === "EPIPE") process.exit(0);
  throw e;
});

process.exitCode = await mainAsync(process.argv.slice(2), {
  out: (text) => process.stdout.write(text.endsWith("\n") ? text : `${text}\n`),
  err: (text) => process.stderr.write(`${text}\n`),
  cwd: process.cwd(),
  stdin: () => readFileSync(0, "utf8"),
  env: process.env,
});
