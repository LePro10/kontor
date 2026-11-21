import { describe, expect, it } from "vitest";
import { suggestTheme } from "@kontor/core";
import { Deck, getStoryline, inspectTitles, listStorylines, pptxOps } from "../src/index.js";
import { fails, run } from "./helpers.js";

/** Answers every question of a storyline with a sentence derived from the question. */
function answers(name: string, skipOptional = false) {
  const s = getStoryline(name)!;
  return {
    storyline: name,
    message: "The pilot paid for itself within one year.",
    sections: s.sections.map((sec, i) => ({
      claim: `Chapter ${i + 1} shows that the plan works in practice.`,
      slides: sec.slides.map((sl, j) => (skipOptional && sl.optional ? null : `Slide ${i + 1}.${j + 1} proves one point of the chapter.`)),
    })),
  };
}

describe("deck.storyline", () => {
  it("is registered", () => {
    expect(pptxOps.get("deck.storyline")).toBeDefined();
  });

  for (const s of listStorylines()) {
    it(`builds the ghost deck of "${s.name}"`, () => {
      const deck = Deck.empty();
      run(deck, [{ op: "deck.create", theme: "auto", purpose: s.purpose, tone: s.tone, mode: s.mode, title: "Pilot review" }, { op: "deck.storyline", ...answers(s.name) }]);
      const required = s.sections.reduce((n, sec) => n + sec.slides.length, 0);
      expect(deck.slides().length).toBeGreaterThanOrEqual(required);
      expect(inspectTitles(deck).some((t) => t.title === "Slide 1.1 proves one point of the chapter.")).toBe(true);
    });
  }

  it("leaves optional slides out when their answer is null", () => {
    const s = listStorylines().find((x) => x.sections.some((sec) => sec.slides.some((sl) => sl.optional)))!;
    const full = Deck.empty();
    run(full, [{ op: "deck.create", mode: s.mode }, { op: "deck.storyline", ...answers(s.name) }]);
    const short = Deck.empty();
    run(short, [{ op: "deck.create", mode: s.mode }, { op: "deck.storyline", ...answers(s.name, true) }]);
    expect(short.slides().length).toBeLessThan(full.slides().length);
  });

  it("names the missing answer", () => {
    const a = answers("pitch");
    a.sections[0]!.slides[0] = null;
    const err = fails(Deck.empty(), [{ op: "deck.create" }, { op: "deck.storyline", ...a }]);
    expect(["storyline_incomplete", "invalid_args"]).toContain(err.code);
  });

  it("rejects unknown storylines", () => {
    const a = { ...answers("pitch"), storyline: "nope" };
    expect(fails(Deck.empty(), [{ op: "deck.create" }, { op: "deck.storyline", ...a }]).code).toBeDefined();
  });
});

describe("review fixes", () => {
  it("rejects more answers than the template has slides", () => {
    const a = answers("pitch");
    a.sections[0]!.slides.push("One sentence too many for this chapter.");
    expect(fails(Deck.empty(), [{ op: "deck.create" }, { op: "deck.storyline", ...a }]).code).toBe("storyline_too_many");
  });

  it('deck.setTheme { theme: "auto" } decides from the deck title', () => {
    const deck = Deck.empty();
    run(deck, [{ op: "deck.create", theme: "swiss", title: "Nachhaltige Landwirtschaft und Naturschutz" }, { op: "deck.setTheme", theme: "auto" }]);
    expect(deck.theme().tokens.name).toBe(suggestTheme({ topic: "Nachhaltige Landwirtschaft und Naturschutz" })[0]!.theme);
  });
});
