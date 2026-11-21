import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { KontorError } from "@kontor/core";

type Resvg = typeof import("@resvg/resvg-wasm");
let ready: Promise<Resvg> | undefined;

function load(): Promise<Resvg> {
  ready ??= (async () => {
    let mod: Resvg;
    let wasmPath: string;
    try {
      mod = await import("@resvg/resvg-wasm");
      wasmPath = createRequire(import.meta.url).resolve("@resvg/resvg-wasm/index_bg.wasm");
    } catch {
      throw new KontorError("svg_unavailable", "SVG rendering needs the optional package @resvg/resvg-wasm", "Install @resvg/resvg-wasm");
    }
    await mod.initWasm(await readFile(wasmPath));
    return mod;
  })();
  ready.catch(() => {
    ready = undefined;
  });
  return ready;
}

/** Render an SVG to PNG bytes at the given pixel width. */
export async function rasterizeSvg(svg: string, widthPx: number): Promise<Uint8Array> {
  const { Resvg } = await load();
  try {
    const r = new Resvg(svg, { fitTo: { mode: "width", value: Math.max(1, Math.round(widthPx)) } });
    return r.render().asPng();
  } catch {
    throw new KontorError("svg_invalid", "The SVG could not be rendered", "Check that the source is well-formed SVG.");
  }
}
