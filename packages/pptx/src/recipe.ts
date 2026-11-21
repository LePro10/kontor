/**
 * The deck recipe: decisions taken once per deck (from theme and seed) so the deck stays one thing
 * while its slides vary - how the title slide uses a picture, how chapters look, where the accent
 * color fills a slide, how pictures are treated (docs/design/spec-slides.md, section 8).
 */
import { hashSeed, type ImageTreatment, type Theme } from "@kontor/core";

export interface DeckRecipe {
  /** Title slide with a picture: full picture, half picture, or picture with a color field. */
  title: "full" | "half" | "field";
  /** Chapter dividers: one line on a color field, or with a large numeral behind it. */
  section: "line" | "numeral";
  /** Where the accent color fills a whole slide. */
  accentArea: "section" | "section+closing";
  /** Picture language: every picture of the deck gets the same treatment. */
  treatment: ImageTreatment;
  cards: "none" | "fill" | "rule";
  /** Alignment of the special slides (title, chapter, statement, closing). */
  align: "left" | "center";
}

export function recipeFor(theme: Theme, seed: number): DeckRecipe {
  const pick = <T>(salt: string, options: readonly T[]): T => options[hashSeed(seed, salt) % options.length]!;
  return {
    title: theme.style.titleImage,
    section: pick("section", ["line", "numeral"] as const),
    accentArea: pick("accent", ["section", "section+closing"] as const),
    treatment: theme.imageTreatment,
    cards: theme.style.card,
    align: theme.style.heroAlign,
  };
}
