import { describe, expect, it } from "vitest";
import { getTheme, suggestTheme } from "@kontor/core";
import { Document } from "../src/index.js";
import { fails, run } from "./helpers.js";

const themeOf = (create: Record<string, unknown>): string => {
  const doc = Document.empty();
  run(doc, [{ op: "doc.create", ...create }]);
  return doc.theme().theme.name;
};
const firstLight = (topic: string) => suggestTheme({ topic, dark: false, purpose: "report" }).find((x) => getTheme(x.theme)?.dark === false)!.theme;

describe('doc.create { theme: "auto" }', () => {
  it("picks a light theme that fits the topic", () => {
    for (const topic of ["Nachhaltige Landwirtschaft im Alpenraum", "Quartalsbericht Finanzen", "Release notes for our developer API", "Die Tiefsee: ein Dokumentarfilm"]) {
      const name = themeOf({ theme: "auto", topic });
      expect(name).toBe(firstLight(topic));
      expect(getTheme(name)!.dark).toBe(false);
    }
  });

  it("falls back to the title and stays deterministic", () => {
    const title = "Angebot Photovoltaik und Wärmepumpe";
    expect(themeOf({ theme: "auto", title })).toBe(firstLight(title));
    expect(themeOf({ theme: "auto", title })).toBe(themeOf({ theme: "auto", title }));
  });

  it("still rejects unknown theme names", () => {
    expect(fails(Document.empty(), [{ op: "doc.create", theme: "does-not-exist" }]).code).toBe("unknown_theme");
  });
});
