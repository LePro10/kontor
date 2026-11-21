/**
 * Input of the Morph story engine (op `deck.morphStory`): a topic-agnostic description of a deck in
 * the "morph stage" style. The engine turns it into primitive ops (slide.add, shape.add*, ...);
 * colours and fonts come from the deck theme, so the same story works in every theme.
 */
import { z } from "zod";
import { ImageCreditSchema } from "../archetypes/index.js";

const ItemId = z.string().regex(/^[a-z0-9][a-z0-9-]{0,30}$/, "lowercase letters, digits and hyphens");
const Hex = z.string().regex(/^#[0-9a-fA-F]{6}$/);
/** A path or data URI, a provider reference, or what executeAsync makes of such a reference (loaded file plus credit and focus). */
export const ImageSrc = z.union([
  z.string().min(1),
  z.strictObject({ provider: z.string().min(1), id: z.string().min(1) }),
  z.strictObject({ src: z.string().min(1), credit: ImageCreditSchema.optional(), focus: z.strictObject({ x: z.number().min(0).max(1), y: z.number().min(0).max(1) }).optional() }),
]);

export const MorphItemSchema = z.strictObject({
  id: ItemId.describe("Stable id of the object; it carries the Morph pairing across slides"),
  label: z.string().min(1).max(40).describe("Name of the object, shown under it in the line-up and large in the spotlight"),
  text: z.string().max(240).optional().describe("One or two sentences for the spotlight and the card"),
  detail: z.string().max(60).optional().describe('Short second line, e.g. "Mars, 1976 to 1982"'),
  value: z.number().finite().min(0).optional().describe("Figure for the bars scene (same unit for all items, not negative)"),
  valueLabel: z.string().max(28).optional().describe('How the figure is written on the slide, e.g. "243 days". Default: the number plus the unit of the scene'),
  image: ImageSrc.optional().describe("File path, data URI or { provider, id }. Without a picture the object is drawn as a coloured shape with its number"),
  alt: z.string().max(200).optional(),
  imageShape: z.enum(["cutout", "circle", "card"]).default("circle").describe("cutout: transparent picture shown as is; circle: cropped to a disc; card: rounded rectangle"),
  color: Hex.optional().describe("Colour of the object (band, bar). Default: taken from the theme accents"),
});

const sceneBase = {
  notes: z.string().max(1200).optional().describe("Speaker notes of the first slide of the scene"),
  duration: z.number().int().min(300).max(4000).optional().describe("Morph duration into this scene in ms. Default: the story duration"),
};
const Title = z.string().min(1).max(90);

export const MorphSceneSchema = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("cover"), title: Title, subtitle: z.string().max(140).optional(), hero: ItemId.optional().describe("Item shown large on the cover. Default: none, all items wait off the slide"), ...sceneBase }),
  z.strictObject({ kind: z.literal("lineup"), title: Title, text: z.string().max(200).optional(), scale: z.enum(["equal", "value"]).default("equal").describe("value: sizes follow item.value (square-root scale, smallest stays visible)"), ...sceneBase }),
  z.strictObject({ kind: z.literal("spotlight"), item: ItemId, title: Title.optional().describe("Default: the label of the item"), text: z.string().max(240).optional().describe("Default: the text of the item"), fact: z.strictObject({ value: z.string().min(1).max(14), label: z.string().min(1).max(60) }).optional().describe("One large figure with its meaning"), ...sceneBase }),
  z.strictObject({ kind: z.literal("bars"), title: Title, unit: z.string().max(20).optional(), source: z.string().min(3).max(160).describe("Where the figures come from; printed on the slide"), highlight: ItemId.optional(), items: z.array(ItemId).min(2).max(6).optional().describe("Default: all items that have a value"), ...sceneBase }),
  z.strictObject({ kind: z.literal("cards"), title: Title, focus: z.array(ItemId).min(1).max(6).describe("One slide per entry: the focus frame moves to that card"), ...sceneBase }),
  z.strictObject({ kind: z.literal("statement"), text: z.string().min(1).max(160), emphasis: z.string().max(40).optional().describe("Word or phrase of the text set in the accent colour"), ...sceneBase }),
  z.strictObject({ kind: z.literal("closing"), title: Title, text: z.string().max(200).optional(), ...sceneBase }),
]);

export const MorphStorySchema = z.strictObject({
  look: z.enum(["bold", "minimal", "cinematic"]).default("bold").describe("bold: saturated colour band, heavy display type; minimal: one quiet shape, much white space; cinematic: dark stage, pictures large"),
  items: z.array(MorphItemSchema).min(2).max(6).describe("The recurring objects of the story (2 to 6)"),
  scenes: z.array(MorphSceneSchema).min(2).max(24),
  duration: z.number().int().min(300).max(4000).default(1400).describe("Default Morph duration in ms"),
  language: z.enum(["de", "en"]).default("en").describe("Language of fixed words such as the source prefix"),
  credits: z.boolean().default(true).describe("Append a picture credits slide when provider pictures are used"),
  keyPrefix: z.string().regex(/^[a-z0-9-]{1,12}$/).default("m").describe("Prefix of the slide keys (m-01, m-02, ...)"),
});

export type MorphItem = z.infer<typeof MorphItemSchema>;
export type MorphScene = z.infer<typeof MorphSceneSchema>;
export type MorphStory = z.infer<typeof MorphStorySchema>;
export type MorphStoryInput = z.input<typeof MorphStorySchema>;
