import { describe, expect, it } from "vitest";
import { listThemes } from "@kontor/core";
import { Deck, lintDeck, readTransition, type MorphTimelineInput } from "../src/index.js";
import { fails, run, slideXml } from "./helpers.js";

const WHEN = ["1960", "1975", "1989", "2001", "2010", "2015", "2020", "2026"];
const LONG_WHEN = ["Step 1 of eight", "Quarter 3, 2024", "10.935 m", "Week 12", "Phase two (b)", "1989 to 1994", "Milestone 7", "Final review"];
const LABEL = "The crew reaches the bottom at last";
const LONG_LABEL = "A heading at the full forty characters ok";
const TEXT = "Two people sat in the steel sphere for almost five hours on the way down, saw the sea floor for twenty minutes and then started the long way back up.";

function spec(count: number, long = false): MorphTimelineInput {
  return {
    title: long ? "Eight stations show how slowly the idea became something people could rely on" : "Five decades led to this dive",
    stations: Array.from({ length: count }, (_, i) => ({ id: `s${i + 1}`, when: (long ? LONG_WHEN : WHEN)[i]!, label: long ? LONG_LABEL.slice(0, 40) : LABEL, text: TEXT })),
  };
}

function build(theme: string, input: MorphTimelineInput): Deck {
  const deck = Deck.empty();
  run(deck, [{ op: "deck.create", theme, mode: "present" }, { op: "deck.morphTimeline", ...input }]);
  return deck;
}

/** Names of the Morph shapes of a slide, in z-order. */
function morphNames(deck: Deck, index: number): string[] {
  return [...slideXml(deck, index).matchAll(/<p:cNvPr[^>]*\bname="(!![^"]*)"/g)].map((m) => m[1]!);
}

function check(deck: Deck, count: number): void {
  const findings = lintDeck(deck).filter((f) => f.severity === "error" || f.severity === "warning");
  expect(findings.map((f) => `${f.rule} slide ${f.slide ?? "-"}: ${f.message}`)).toEqual([]);
  expect(deck.slides().length).toBe(count + 2);
  const first = morphNames(deck, 1);
  // track + per station: dot, marker + title
  expect(first.length).toBe(2 + count * 2);
  for (let i = 1; i <= count + 2; i++) {
    expect(morphNames(deck, i)).toEqual(first);
    expect(readTransition(deck.slide(i))?.type ?? null).toBe(i === 1 ? null : "morph");
    expect(slideXml(deck, i)).not.toContain("<p:grpSp>");
  }
}

describe("deck.morphTimeline", () => {
  for (const theme of listThemes().map((t) => t.name)) {
    for (const count of [3, 5, 8]) {
      it(`${theme}: ${count} stations build a clean Morph sequence`, () => check(build(theme, spec(count)), count));
    }
    it(`${theme}: long markers, headings and title still fit`, () => check(build(theme, spec(8, true)), 8));
  }

  it("rejects duplicate station ids", () => {
    const input = spec(3);
    input.stations[1]!.id = "s1";
    expect(fails(Deck.empty(), [{ op: "deck.create" }, { op: "deck.morphTimeline", ...input }]).code).toBe("duplicate_item");
  });
});
