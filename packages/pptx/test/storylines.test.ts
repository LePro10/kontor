import { describe, expect, it } from "vitest";
import { Deck, EVIDENCE, STORYLINES, describeStorylines, getStoryline, listStorylines, storylineOutline } from "../src/index.js";
import { run } from "./helpers.js";

const total = (n: string) => getStoryline(n)!.sections.reduce((a, s) => a + s.slides.length, 0);

function fullAnswers(name: string, withOptional: boolean) {
  const sl = getStoryline(name)!;
  return {
    message: "Answer of the deck.",
    title: "Title",
    sections: sl.sections.map((sec, i) => ({
      claim: `Section ${i} claim.`,
      slides: sec.slides.map((s, j) => (s.optional && !withOptional ? undefined : `Slide ${i}.${j} claim.`)),
    })),
  };
}

describe("storylines", () => {
  it("has 8 well-formed storylines", () => {
    expect(STORYLINES).toHaveLength(8);
    expect(new Set(STORYLINES.map((s) => s.name)).size).toBe(8);
    expect(listStorylines()).toHaveLength(8);
    for (const s of STORYLINES) {
      expect(s.sections.length).toBeGreaterThanOrEqual(3);
      expect(s.sections.length).toBeLessThanOrEqual(5);
      expect(total(s.name)).toBeGreaterThanOrEqual(7);
      expect(total(s.name)).toBeLessThanOrEqual(14);
      expect(s.messageQuestion.endsWith("?")).toBe(true);
      expect(new Set(s.sections.flatMap((x) => x.slides.map((y) => y.evidence))).size).toBeGreaterThan(1);
      for (const sec of s.sections) {
        expect(sec.question.endsWith("?")).toBe(true);
        for (const sl of sec.slides) {
          expect(sl.question.endsWith("?")).toBe(true);
          expect(EVIDENCE).toContain(sl.evidence);
        }
      }
    }
  });

  it("describes them", () => {
    const d = describeStorylines();
    expect(d.map((x) => x.name)).toEqual(STORYLINES.map((x) => x.name));
    expect(d[0]!.slides).toBe(total(d[0]!.name));
  });

  for (const s of STORYLINES) {
    it(`${s.name}: outline runs in deck.outline`, () => {
      for (const withOptional of [true, false]) {
        const outline = storylineOutline(s.name, fullAnswers(s.name, withOptional));
        const deck = Deck.empty();
        run(deck, [{ op: "deck.create", theme: "swiss", mode: s.mode }, { op: "deck.outline", ...outline }]);
      }
    });
  }

  it("drops optional slides without answer", () => {
    const withOpt = storylineOutline("pitch", fullAnswers("pitch", true)) as any;
    const without = storylineOutline("pitch", fullAnswers("pitch", false)) as any;
    const n = (o: any) => o.sections.reduce((a: number, x: any) => a + x.slides.length, 0);
    expect(n(withOpt)).toBe(total("pitch"));
    expect(n(without)).toBeLessThan(n(withOpt));
  });

  it("throws storyline_incomplete naming section and slide", () => {
    const a = fullAnswers("pitch", true);
    a.sections[0]!.slides[0] = undefined;
    try {
      storylineOutline("pitch", a);
      expect.unreachable();
    } catch (e: any) {
      expect(e.code).toBe("storyline_incomplete");
      expect(e.message).toContain("problem");
      expect(e.message).toContain("pain");
    }
  });
});
