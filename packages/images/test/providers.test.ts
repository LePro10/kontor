import { describe, expect, it } from "vitest";
import { KontorError } from "@kontor/core";
import { commons, openverse, pexels, unsplash, localProvider } from "../src/index.js";
import { fakeFetch, json } from "./helpers.js";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { encodeJpeg } from "../src/pixels.js";
import { raster } from "./helpers.js";

const ovItem = (id: string, license: string, extra: object = {}) => ({
  id,
  title: "Apple orchard",
  url: `https://img.test/${id}.jpg`,
  thumbnail: `https://api.openverse.org/v1/images/${id}/thumb/`,
  width: 1024,
  height: 768,
  creator: "luigig",
  license,
  license_version: "2.0",
  license_url: `https://creativecommons.org/licenses/${license}/2.0/`,
  foreign_landing_url: "https://www.flickr.com/photos/1/2",
  attribution: `"Apple orchard" by luigig is licensed under CC ${license.toUpperCase()} 2.0.`,
  tags: [{ name: "orchard" }, { name: "fruit" }],
  ...extra,
});

describe("openverse", () => {
  it("maps fields, sends the right query and drops share-alike and nc/nd", async () => {
    const { fetch, calls } = fakeFetch(() =>
      json({ results: [ovItem("a", "by"), ovItem("b", "by-sa"), ovItem("c", "by-nc"), ovItem("d", "cc0")] }),
    );
    const res = await openverse({ fetch }).search({ query: "apple orchard", orientation: "landscape", count: 4 });
    expect(res.map((c) => c.id)).toEqual(["a", "d"]);
    const a = res[0]!;
    expect(a.license).toMatchObject({ id: "by", version: "2.0", attributionRequired: true });
    expect(a.attribution.creator).toBe("luigig");
    expect(a.attribution.sourceUrl).toContain("flickr");
    expect(a.tags).toEqual(["orchard", "fruit"]);
    expect(res[1]!.license.attributionRequired).toBe(false);
    const u = new URL(calls[0]!.url);
    expect(u.searchParams.get("license_type")).toBe("commercial,modification");
    expect(u.searchParams.get("aspect_ratio")).toBe("wide");
    expect(calls[0]!.headers["User-Agent"]).toBe("image-search-client/0.1");
  });

  it("keeps share-alike on request; get returns null on 404", async () => {
    const { fetch } = fakeFetch((u) => (u.pathname.endsWith("/missing/") ? new Response("", { status: 404 }) : json({ results: [ovItem("b", "by-sa")] })));
    const p = openverse({ fetch });
    expect(await p.search({ query: "x y", allowShareAlike: true })).toHaveLength(1);
    expect(await p.get("missing")).toBeNull();
  });
});

describe("commons", () => {
  const page = (pageid: number, index: number, mime: string, license: string, extra: object = {}) => ({
    pageid,
    title: `File:Orchard ${pageid}.jpg`,
    index,
    imageinfo: [
      {
        url: `https://upload.test/${pageid}.jpg`,
        thumburl: `https://thumb.test/${pageid}-1920.jpg`,
        width: 8000,
        height: 5000,
        mime,
        descriptionurl: `https://commons.wikimedia.org/wiki/File:Orchard_${pageid}.jpg`,
        extmetadata: {
          ObjectName: { value: "Orchards in snow" },
          Artist: { value: '<a href="//x">Jane &amp; Doe</a>' },
          ImageDescription: { value: "<p>Apple trees in <b>snow</b></p>" },
          LicenseShortName: { value: license },
          LicenseUrl: { value: "https://creativecommons.org/licenses/by/4.0" },
          AttributionRequired: { value: "true" },
          Categories: { value: "Apple orchards|Snow" },
        },
        ...extra,
      },
    ],
  });

  it("keeps jpeg/png with accepted licences, strips HTML, filters SA", async () => {
    const { fetch, calls } = fakeFetch(() =>
      json({
        query: {
          pages: {
            "2": page(2, 2, "image/png", "CC BY-SA 4.0"),
            "1": page(1, 1, "image/jpeg", "CC BY 4.0"),
            "3": page(3, 3, "image/svg+xml", "CC BY 4.0"),
            "4": page(4, 4, "image/jpeg", "Public domain"),
            "5": page(5, 5, "image/jpeg", "GFDL"),
          },
        },
      }),
    );
    const res = await commons({ fetch }).search({ query: "apple orchard" });
    expect(res.map((c) => c.id)).toEqual(["1", "4"]);
    expect(res[0]).toMatchObject({
      fullUrl: "https://thumb.test/1-1920.jpg",
      description: "Apple trees in snow",
      license: { id: "by", version: "4.0", attributionRequired: true },
    });
    expect(res[0]!.attribution.creator).toBe("Jane & Doe");
    expect(res[0]!.attribution.text).toBe('"Orchards in snow" by Jane & Doe, CC BY 4.0, via Wikimedia Commons');
    expect(res[1]!.license.id).toBe("pdm");
    const u = new URL(calls[0]!.url);
    expect(u.searchParams.get("gsrnamespace")).toBe("6");
    expect(u.searchParams.get("iiurlwidth")).toBe("1920");
  });

  it("downloads a thumbnail of the requested width, never the original", async () => {
    const { fetch, calls } = fakeFetch(
      (u) => (u.hostname === "commons.wikimedia.org" ? json({ query: { pages: { "1": page(1, 1, "image/jpeg", "CC BY 4.0", { thumburl: "https://thumb.test/1-800.jpg" }) } } }) : undefined),
      (u) => (u.hostname === "thumb.test" ? new Response(new Uint8Array([1, 2, 3])) : undefined),
    );
    const p = commons({ fetch });
    const c = (await p.get("1"))!;
    const bytes = await p.download(c, 800);
    expect(bytes).toHaveLength(3);
    expect(new URL(calls.at(-2)!.url).searchParams.get("iiurlwidth")).toBe("800");
    expect(calls.at(-1)!.url).toBe("https://thumb.test/1-800.jpg");
    expect(calls.some((c) => c.url.includes("upload.test"))).toBe(false);
  });
});

describe("unsplash", () => {
  const photo = {
    id: "abc",
    width: 4000,
    height: 3000,
    description: "Rows of apple trees",
    alt_description: "orchard in autumn",
    color: "#a0b0c0",
    urls: { raw: "https://images.unsplash.test/photo-1?ixid=x", small: "https://images.unsplash.test/s" },
    links: { html: "https://unsplash.com/photos/abc", download_location: "https://api.unsplash.com/photos/abc/download" },
    user: { name: "Jane Doe" },
    tags: [{ title: "orchard" }],
  };

  it("maps results, sends Client-ID, downloads with width and triggers the download endpoint once", async () => {
    const { fetch, calls } = fakeFetch(
      (u) => (u.pathname === "/search/photos" ? json({ results: [photo] }) : undefined),
      (u) => (u.pathname === "/photos/abc/download" ? json({ url: "x" }) : undefined),
      (u) => (u.hostname === "images.unsplash.test" ? new Response(new Uint8Array([9, 9])) : undefined),
    );
    const p = unsplash({ key: "SECRETKEY", fetch });
    const [c] = await p.search({ query: "orchard", orientation: "square", color: "#ff0000" });
    expect(c).toMatchObject({ id: "abc", avgColor: "A0B0C0", license: { id: "unsplash", attributionRequired: false } });
    expect(c!.attribution.text).toBe("Photo by Jane Doe on Unsplash");
    expect(calls[0]!.headers.Authorization).toBe("Client-ID SECRETKEY");
    const u = new URL(calls[0]!.url);
    expect(u.searchParams.get("orientation")).toBe("squarish");
    expect(u.searchParams.get("color")).toBe("red");
    await p.download(c!, 1920);
    await p.download(c!, 1920);
    const dl = calls.filter((x) => x.url.includes("images.unsplash.test"));
    expect(dl[0]!.url).toBe("https://images.unsplash.test/photo-1?ixid=x&w=1920&q=85&fm=jpg");
    expect(calls.filter((x) => x.url.includes("/download"))).toHaveLength(1);
  });
});

describe("pexels", () => {
  it("maps results and downloads the original with size parameters", async () => {
    const { fetch, calls } = fakeFetch(
      (u) =>
        u.pathname === "/v1/search"
          ? json({ photos: [{ id: 77, width: 5000, height: 3000, url: "https://www.pexels.com/photo/77/", photographer: "Max", avg_color: "#112233", alt: "Harbour at dusk", src: { original: "https://images.pexels.test/77.jpeg", medium: "https://images.pexels.test/m.jpeg" } }] })
          : undefined,
      (u) => (u.hostname === "images.pexels.test" ? new Response(new Uint8Array([1])) : undefined),
    );
    const p = pexels({ key: "PEXKEY", fetch });
    const [c] = await p.search({ query: "harbour dusk", color: "#112233" });
    expect(c).toMatchObject({ id: "77", license: { id: "pexels", attributionRequired: false } });
    expect(c!.attribution.text).toBe("Photo by Max on Pexels");
    expect(calls[0]!.headers.Authorization).toBe("PEXKEY");
    expect(new URL(calls[0]!.url).searchParams.get("color")).toBe("112233");
    await p.download(c!, 1600);
    expect(calls.at(-1)!.url).toBe("https://images.pexels.test/77.jpeg?auto=compress&cs=tinysrgb&w=1600");
    expect(calls.at(-1)!.headers.Authorization).toBeUndefined();
  });
});

describe("key hygiene", () => {
  it("never puts the key, URL or headers into an error message (HTTP 401)", async () => {
    const { fetch } = fakeFetch(() => new Response("nope", { status: 401 }));
    for (const p of [unsplash({ key: "SECRETKEY", fetch }), pexels({ key: "SECRETKEY", fetch })]) {
      const err = await p.search({ query: "orchard rows" }).catch((e: unknown) => e);
      expect(err).toBeInstanceOf(KontorError);
      const e = err as KontorError;
      expect(e.message).toBe(`${p.name}: HTTP 401`);
      expect(JSON.stringify([e.message, e.hint, e.stack?.split("\n")[0]])).not.toContain("SECRETKEY");
      expect(e.message).not.toContain("http");
    }
  });

  it("network failures do not leak the underlying message", async () => {
    const fetch = (async () => {
      throw new Error("connect ECONNREFUSED https://api.pexels.com/v1/search?query=x Authorization: SECRETKEY");
    }) as typeof globalThis.fetch;
    const err = (await pexels({ key: "SECRETKEY", fetch }).search({ query: "x y" }).catch((e: unknown) => e)) as KontorError;
    expect(err.code).toBe("provider_network_error");
    expect(err.message).not.toContain("SECRETKEY");
    expect(err.message).not.toContain("api.pexels.com");
  });

  it("enforces maxBytes", async () => {
    const { fetch } = fakeFetch(() => new Response(new Uint8Array(100)));
    const p = openverse({ fetch, maxBytes: 50 });
    await expect(p.download({ provider: "openverse", id: "x", width: 1, height: 1, thumbUrl: "", fullUrl: "https://a.test/x.jpg", license: { id: "cc0", attributionRequired: false }, attribution: { text: "", sourceUrl: "" } }, 100)).rejects.toMatchObject({ code: "provider_response_too_large" });
  });
});

describe("localProvider", () => {
  it("lists image files, matches names first, rejects path traversal", async () => {
    const dir = mkdtempSync(join(tmpdir(), "kontor-local-"));
    const jpg = encodeJpeg(raster(40, 20, () => [200, 100, 50]));
    writeFileSync(join(dir, "harbour-dusk.jpg"), jpg);
    writeFileSync(join(dir, "other.jpg"), jpg);
    writeFileSync(join(dir, "notes.txt"), "x");
    const p = localProvider(dir);
    const res = await p.search({ query: "harbour" });
    expect(res.map((c) => c.id)).toEqual(["harbour-dusk.jpg", "other.jpg"]);
    expect(res[0]).toMatchObject({ width: 40, height: 20, license: { id: "own" } });
    expect(await p.get("../x.jpg")).toBeNull();
    expect((await p.download(res[0]!, 100)).length).toBe(jpg.length);
  });
});
