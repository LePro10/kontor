import { describe, expect, it } from "vitest";
import { analyzeImage, applyTreatment, cropRaster, decodeImage, encodeJpeg, encodePng, imageSize, prepareForEmbed, resizeRaster } from "../src/index.js";
import { raster } from "./helpers.js";

const gradient = raster(200, 120, (x, y) => [Math.round((x / 199) * 255), Math.round((x / 199) * 200), Math.round(60 + (y / 119) * 40)]);

describe("codecs and geometry", () => {
  it("round-trips PNG exactly and JPEG approximately", () => {
    const png = decodeImage(encodePng(gradient))!;
    expect(Array.from(png.data.subarray(0, 40))).toEqual(Array.from(gradient.data.subarray(0, 40)));
    const jpg = decodeImage(encodeJpeg(gradient))!;
    expect(jpg.width).toBe(200);
    expect(Math.abs(jpg.data[400]! - gradient.data[400]!)).toBeLessThan(12);
    expect(decodeImage(new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]))).toBeNull();
    expect(imageSize(encodeJpeg(gradient))).toEqual({ width: 200, height: 120 });
    expect(imageSize(encodePng(gradient))).toEqual({ width: 200, height: 120 });
  });

  it("downscales by area average and never upscales", () => {
    const half = resizeRaster(raster(200, 120, (x, y) => ((x + y) % 2 ? [255, 255, 255] : [0, 0, 0])), 100);
    expect([half.width, half.height]).toEqual([100, 60]);
    expect(half.data[0]).toBeGreaterThan(100); // alternating pixels average to grey
    expect(half.data[0]).toBeLessThan(160);
    expect(resizeRaster(gradient, 500)).toBe(gradient);
    const boxed = resizeRaster(gradient, 100, 30);
    expect(boxed.height).toBe(30);
  });

  it("crops", () => {
    const c = cropRaster(gradient, 10, 5, 50, 40);
    expect([c.width, c.height]).toEqual([50, 40]);
    expect(c.data[0]).toBe(gradient.data[(5 * 200 + 10) * 4]);
  });
});

describe("treatments", () => {
  it("mono makes r=g=b", () => {
    const m = applyTreatment(gradient, "mono");
    for (let i = 0; i < m.data.length; i += 4) expect(m.data[i]).toBe(m.data[i + 1]);
  });
  it("duotone maps luminance between the two colours", () => {
    const px = raster(2, 1, (x) => (x === 0 ? [0, 0, 0] : [255, 255, 255]));
    const d = applyTreatment(px, "duotone", { dark: "#102030", light: "#F0E0D0" });
    expect(Array.from(d.data.subarray(0, 3))).toEqual([0x10, 0x20, 0x30]);
    expect(Array.from(d.data.subarray(4, 7))).toEqual([0xf0, 0xe0, 0xd0]);
  });
  it("muted lowers saturation and brightness", () => {
    const px = raster(1, 1, () => [200, 50, 50]);
    const m = applyTreatment(px, "muted");
    const spread = (d: Uint8Array) => Math.max(d[0]!, d[1]!, d[2]!) - Math.min(d[0]!, d[1]!, d[2]!);
    expect(spread(m.data)).toBeLessThan(spread(px.data) * 0.5);
    expect(m.data[0]).toBeLessThan(200);
  });
});

describe("prepareForEmbed", () => {
  const big = encodeJpeg(raster(400, 200, (x, y) => [x % 256, y % 256, 90]));
  it("downscales and re-encodes as JPEG", () => {
    const r = prepareForEmbed(big, { maxWidth: 100 });
    expect(r).toMatchObject({ ext: "jpeg", width: 100, height: 50, changed: true });
    expect(decodeImage(r.bytes)!.width).toBe(100);
  });
  it("returns the original when nothing changes", () => {
    const r = prepareForEmbed(big, { maxWidth: 1920, treatment: "natural" });
    expect(r.changed).toBe(false);
    expect(r.bytes).toBe(big);
  });
  it("bakes mono and duotone into the pixels", () => {
    const m = decodeImage(prepareForEmbed(big, { maxWidth: 1920, treatment: "mono" }).bytes)!;
    expect(Math.abs(m.data[40]! - m.data[41]!)).toBeLessThan(6);
    const d = decodeImage(prepareForEmbed(big, { maxWidth: 1920, treatment: "duotone", colors: { dark: "#000000", light: "#FF0000" } }).bytes)!;
    expect(d.data[41]!).toBeLessThan(10);
    expect(d.data[40]!).toBeGreaterThan(d.data[41]!);
  });
  it("keeps PNG for real transparency and for forcePng, JPEG otherwise", () => {
    const t = encodePng(raster(20, 20, (x) => [10, 20, 30, x < 10 ? 0 : 255]));
    expect(prepareForEmbed(t, { maxWidth: 10 }).ext).toBe("png");
    const opaque = encodePng(raster(20, 20, () => [10, 20, 30]));
    expect(prepareForEmbed(opaque, { maxWidth: 10 }).ext).toBe("jpeg");
    expect(prepareForEmbed(opaque, { maxWidth: 10, forcePng: true }).ext).toBe("png");
    expect(prepareForEmbed(big, { maxWidth: 1920, forcePng: true }).ext).toBe("png");
  });
  it("throws on non-images", () => {
    expect(() => prepareForEmbed(new Uint8Array(20), { maxWidth: 10 })).toThrow(/valid JPEG/);
  });
});

describe("analyzeImage", () => {
  it("smooth gradient has near-zero edge energy", () => {
    const s = analyzeImage(encodePng(gradient))!;
    expect(s.edgeEnergy).toBeLessThan(0.02);
    expect(s.width).toBe(200);
    expect(s.luma).toHaveLength(9);
    expect(s.detail).toHaveLength(9);
    expect(s.luma[0]!).toBeLessThan(s.luma[2]!); // dark left, bright right
    expect(s.avgColor).toMatch(/^[0-9A-F]{6}$/);
  });
  it("checker pattern is clearly above", () => {
    const s = analyzeImage(encodePng(raster(256, 256, (x, y) => ((x >> 2) + (y >> 2)) % 2 ? [255, 255, 255] : [0, 0, 0])))!;
    expect(s.edgeEnergy).toBeGreaterThan(0.1);
    expect(s.saturation).toBe(0);
  });
  it("focus follows the detail and stays within 0.2..0.8", () => {
    const img = raster(128, 128, (x, y) => (x > 100 && y < 30 && (x + y) % 2 ? [255, 255, 255] : [20, 20, 20]));
    const s = analyzeImage(encodePng(img))!;
    expect(s.focus.x).toBeGreaterThan(0.6);
    expect(s.focus.y).toBeLessThan(0.4);
    expect(s.focus.x).toBeLessThanOrEqual(0.8);
    expect(analyzeImage(new Uint8Array(30))).toBeNull();
  });
});
