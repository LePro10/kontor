import { describe, expect, it } from "vitest";
import { suggestTheme } from "@kontor/core";
import { Deck } from "../src/index.js";
import { fails, run } from "./helpers.js";

const themeOf = (create: Record<string, unknown>): string => {
  const deck = Deck.empty();
  run(deck, [{ op: "deck.create", ...create }]);
  return deck.theme().tokens.name;
};

describe('deck.create { theme: "auto" }', () => {
  it("picks the theme suggestTheme ranks first for the topic", () => {
    for (const topic of ["Nachhaltige Landwirtschaft im Alpenraum", "Release notes for our developer API", "Quartalsbericht Finanzen", "Die Tiefsee: ein Dokumentarfilm"]) {
      expect(themeOf({ theme: "auto", topic })).toBe(suggestTheme({ topic })[0]!.theme);
    }
  });

  it("falls back to the title when no topic is given", () => {
    const title = "Unsere Software-Plattform";
    expect(themeOf({ theme: "auto", title })).toBe(suggestTheme({ topic: title })[0]!.theme);
  });

  it("passes tone, purpose and dark on", () => {
    const hint = { topic: "Jahresrückblick", tone: "cinematic", dark: true } as const;
    expect(themeOf({ theme: "auto", ...hint })).toBe(suggestTheme(hint)[0]!.theme);
    const light = { topic: "Jahresrückblick", purpose: "lesson", dark: false } as const;
    expect(themeOf({ theme: "auto", ...light })).toBe(suggestTheme(light)[0]!.theme);
  });

  it("is deterministic and works as base of an override", () => {
    const a = themeOf({ theme: "auto", topic: "Architektur der Moderne" });
    expect(themeOf({ theme: "auto", topic: "Architektur der Moderne" })).toBe(a);
    const deck = Deck.empty();
    run(deck, [{ op: "deck.create", theme: { base: "auto", colors: { accent1: "#0055FF" } }, topic: "Architektur der Moderne" }]);
    expect(deck.schemeColor("accent1").toUpperCase()).toContain("0055FF");
  });

  it("still rejects unknown theme names", () => {
    expect(fails(Deck.empty(), [{ op: "deck.create", theme: "does-not-exist" }]).code).toBe("unknown_theme");
  });
});
