import { describe, expect, it } from "vitest";
import { getTheme, listThemes, suggestTheme } from "../src/index.js";

const top = (input: Parameters<typeof suggestTheme>[0]) => suggestTheme(input)[0]!.theme;

describe("suggestTheme", () => {
  it("returns every registered theme exactly once, best first", () => {
    const r = suggestTheme({ topic: "Quartalsbericht Q3" });
    expect(r.map((s) => s.theme).sort()).toEqual(listThemes().map((t) => t.name).sort());
    for (let i = 1; i < r.length; i++) expect(r[i - 1]!.score).toBeGreaterThanOrEqual(r[i]!.score);
    for (const s of r) expect(s.reason).toMatch(/\.$/);
  });

  it.each([
    ["Nachhaltigkeitsbericht 2026 der Stadtwerke", "terra"],
    ["Unsere neue KI-Plattform", "midnight"],
    ["Jahresbericht und Bilanz", "editorial"],
    ["Referat für die Schule: Der Wasserkreislauf", "campus"],
    ["Die Geschichte der Tiefsee", "noir"],
    ["Climate and forest restoration", "terra"],
    ["Viral social media showcase for our marketing campaign", "pop"],
    ["Kino", "noir"],
    ["Literatur und Gesellschaft im 19. Jahrhundert", "gazette"],
    ["Culture and literature in the newspaper age", "gazette"],
    ["Maschinenbau und Konstruktion einer Brücke", "blueprint"],
    ["Engineering the national infrastructure", "blueprint"],
  ])("maps %s to %s", (topic, theme) => {
    expect(top({ topic })).toBe(theme);
  });

  it.each([
    [{ topic: "Product launch keynote", tone: "bold", purpose: "talk" }, "stage"],
    [{ topic: "A history of space exploration", tone: "cinematic" }, "noir"],
    [{ topic: "Minimalism in furniture design", tone: "calm" }, "atelier"],
  ] as const)("maps %o to %s", (input, theme) => {
    expect(top(input)).toBe(theme);
  });

  it("sends design topics to swiss or atelier", () => {
    expect(["swiss", "atelier"]).toContain(top({ topic: "Architecture and furniture design" }));
  });

  it("matches short keywords only as whole words", () => {
    // "kino" must not count as "ki", "said" not as "ai".
    const r = suggestTheme({ topic: "Kino said" });
    expect(r.find((s) => s.theme === "midnight")!.score).toBe(0);
  });

  it("does not match keywords hidden inside unrelated words", () => {
    for (const topic of ["Kandidaten", "Prevention", "Kindergarten", "Signature", "Workspace"]) {
      expect(suggestTheme({ topic })[0]!.theme, topic).toBe("editorial");
    }
  });

  it("puts themes of the requested brightness first without dropping the others", () => {
    const darkFirst = suggestTheme({ topic: "Quartalsbericht", dark: true });
    const nDark = listThemes().filter((t) => t.dark).length;
    expect(darkFirst.slice(0, nDark).every((s) => getTheme(s.theme)!.dark)).toBe(true);
    expect(darkFirst.length).toBe(listThemes().length);
    const light = suggestTheme({ topic: "Film noir retrospective", dark: false });
    expect(getTheme(light[0]!.theme)!.dark).toBe(false);
    const maxedLight = suggestTheme({ topic: "Jahresbericht Bilanz Finanzen", tone: "formal", purpose: "report", dark: true });
    expect(getTheme(maxedLight[0]!.theme)!.dark).toBe(true);
    const maxedDark = suggestTheme({ topic: "Film Geschichte Weltraum Tiefsee", tone: "cinematic", purpose: "talk", dark: false });
    expect(getTheme(maxedDark[0]!.theme)!.dark).toBe(false);
  });

  it("uses purpose and tone as weights", () => {
    expect(top({ topic: "Photosynthese", purpose: "lesson" })).toBe("campus");
    expect(top({ topic: "Zahlen", purpose: "report" })).toBe("editorial");
    expect(top({ topic: "Neues Feature", tone: "playful" })).toBe("pop");
  });

  it("falls back to editorial for unknown topics", () => {
    const r = suggestTheme({ topic: "Xylophon Quokka" });
    expect(r[0]!.theme).toBe("editorial");
    expect(r[0]!.reason).toMatch(/default/);
    expect(top({ topic: "" })).toBe("editorial");
  });

  it("is deterministic", () => {
    const input = { topic: "Design system launch for our AI product", tone: "bold" as const, purpose: "pitch" as const };
    expect(suggestTheme(input)).toEqual(suggestTheme(input));
    expect(JSON.stringify(suggestTheme(input))).toBe(JSON.stringify(suggestTheme({ ...input })));
  });
});
