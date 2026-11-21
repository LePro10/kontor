import { describe, expect, it } from "vitest";
import { select } from "@kontor/opc";
import { lintDeck, measureParagraphs, viewShapes } from "../src/index.js";
import { deckWith, fails, run } from "./helpers.js";

describe("agent ergonomics", () => {
  it("explains what a union argument expects instead of just 'Invalid input'", () => {
    const deck = deckWith([{ op: "slide.add", layout: "blank" }]);
    const e = fails(deck, [{ op: "shape.addShape", x: 10, y: 10, w: 100, h: 100, fill: { gradient: ["accent1", "accent2"] } }]);
    expect(e.code).toBe("invalid_args");
    expect(e.message).toContain("fill: Invalid input - expected Fill:");
    expect(e.message).toContain("{ gradient: { angle, stops } }");
  });

  it("accepts shadow: true as the soft default shadow and shadow: false as none", () => {
    const deck = deckWith([{ op: "slide.add", layout: "blank" }, { op: "shape.addShape", id: "a", x: 10, y: 10, w: 100, h: 100, fill: "surface", shadow: true }]);
    const a = deck.resolveShape({ id: "a" }).shape.el;
    expect(select(a, "p:spPr/a:effectLst/a:outerShdw")).toHaveLength(1);
    run(deck, [{ op: "shape.update", id: "a", shadow: false }]);
    expect(select(a, "p:spPr/a:effectLst/a:outerShdw")).toHaveLength(0);
  });

  it("sets text on a filled shape in whichever theme color reads better", () => {
    for (const theme of ["editorial", "swiss", "midnight", "terra"]) {
      const deck = deckWith(
        [
          { op: "slide.add", layout: "blank" },
          { op: "shape.addShape", id: "hot", x: 10, y: 10, w: 200, h: 100, fill: "accent1", text: "On accent" },
          { op: "shape.addShape", id: "calm", x: 10, y: 150, w: 200, h: 100, fill: "surface", text: "On surface" },
          { op: "shape.addShape", id: "hex", x: 10, y: 300, w: 200, h: 100, fill: "#101010", text: "On near black" },
          { op: "shape.addShape", id: "mine", x: 300, y: 10, w: 200, h: 100, fill: "accent1", text: "Explicit", color: "#FFFF00" },
        ],
        { theme },
      );
      const tokens = deck.theme().tokens.colors;
      const colorOf = (id: string) => viewShapes(deck.slide(1)).find((v) => v.ref.id === `kt:${id}`)!.paragraphs[0]!.runs[0]!.color;
      expect([tokens.bg, tokens.text].map((c) => c.replace("#", "").toUpperCase())).toContain(colorOf("hot")!.toUpperCase());
      expect(colorOf("calm")!.toUpperCase()).toBe(tokens.text.replace("#", "").toUpperCase());
      expect(colorOf("mine")!.toUpperCase()).toBe("FFFF00");
      expect(lintDeck(deck).filter((f) => f.rule === "contrast" && f.target !== "kt:mine"), theme).toEqual([]);
    }
  });
});

describe("text-overflow thresholds", () => {
  const TEXT = "A paragraph that is long enough to wrap over several lines in a box of this width, so that the measured height matters.";
  function withHeight(factor: number) {
    const deck = deckWith([{ op: "slide.add", layout: "blank" }, { op: "shape.addText", id: "p", x: 60, y: 60, w: 300, h: 400, text: TEXT }], { theme: "editorial" });
    const view = viewShapes(deck.slide(1)).find((v) => v.ref.id === "kt:p")!;
    const need = measureParagraphs(view.paragraphs, 300).heightPt;
    expect(need).toBeGreaterThan(40);
    run(deck, [{ op: "shape.update", id: "p", h: Math.round(need * factor * 100) / 100 }]);
    return lintDeck(deck, { only: ["text-overflow"] });
  }

  it("is silent when the text fits with the safety margin", () => {
    expect(withHeight(1.06)).toEqual([]);
  });

  it("warns when the text is slightly too tall for its frame", () => {
    for (const factor of [0.97, 0.9]) {
      const findings = withHeight(factor);
      expect(findings.map((f) => [f.rule, f.severity, f.target]), String(factor)).toEqual([["text-overflow", "warning", "kt:p"]]);
      expect(findings[0]!.fix).toMatch(/at least \d+ pt/);
    }
  });

  it("reports an error when a third of the text is cut off", () => {
    expect(withHeight(0.6).map((f) => f.severity)).toEqual(["error"]);
  });
});
