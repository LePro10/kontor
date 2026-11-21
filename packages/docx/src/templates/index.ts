/**
 * Document templates: memo, report, letter, proposal, invoice, meeting-notes, cv, one-pager, briefing.
 * Each one is a recipe - content in, a list of ordinary operations out - so a template can do
 * nothing an agent could not do itself, and everything it builds stays editable through the ids
 * it leaves behind. The seed of the document picks one of the variants.
 */
import { hashSeed, KontorError, listSome, seededRandom } from "@kontor/core";
import { z } from "zod";
import type { Document } from "../document.js";
import { listSections } from "../sections.js";
import { cv } from "./cv.js";
import { invoice } from "./invoice.js";
import { letter } from "./letter.js";
import { meetingNotes } from "./meeting.js";
import { memo } from "./memo.js";
import { onePager } from "./onepager.js";
import { briefing } from "./briefing.js";
import { proposal } from "./proposal.js";
import { report } from "./report.js";
import { formatDate, lineHeightPt, type Op, type TemplateDef } from "./shared.js";

export type { Op, TemplateDef } from "./shared.js";
export { DIN } from "./letterhead.js";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export const TEMPLATES: readonly TemplateDef<any>[] = [memo, report, letter, proposal, invoice, meetingNotes, cv, onePager, briefing];

/** Canonical names followed by the aliases ("offer" = proposal). */
export const TEMPLATE_NAMES: string[] = [...TEMPLATES.map((t) => t.name), ...TEMPLATES.flatMap((t) => t.aliases ?? [])];

export function findTemplate(name: string): TemplateDef {
  const def = TEMPLATES.find((t) => t.name === name || t.aliases?.includes(name));
  if (!def) throw new KontorError("unknown_template", `unknown template "${name}"`, `Available: ${listSome(TEMPLATES.map((t) => t.name))}`);
  return def;
}

export interface TemplateOptions {
  /** Force a variant instead of the seeded choice. */
  variant?: number | undefined;
  /** Date used for "today" (tests). */
  now?: Date | undefined;
}

export interface TemplateRecipe {
  template: string;
  variant: number;
  variantName: string;
  ids: string[];
  ops: Op[];
}

/** The operations a template would run on this document - the recipe, without applying it. */
export function templateOps(doc: Document, name: string, content: Record<string, unknown> = {}, options: TemplateOptions = {}): TemplateRecipe {
  const def = findTemplate(name);
  const parsed = def.schema.safeParse(content);
  if (!parsed.success) {
    const issues = (parsed.error as z.ZodError).issues.map((i) => `${i.path.length ? i.path.map(String).join(".") : "(content)"}: ${i.message}`).join("; ");
    throw new KontorError("invalid_content", `content of template ${def.name}: ${issues}`, `Fields: ${listSome(Object.keys((def.schema as z.ZodObject).shape), 30)}`);
  }
  const count = def.variants.length;
  if (options.variant !== undefined && options.variant >= count) {
    throw new KontorError("invalid_args", `template ${def.name} has ${count} variants (0-${count - 1})`, def.variants.map((v, i) => `${i}: ${v}`).join("; "));
  }
  const variant = options.variant ?? Math.floor(seededRandom(hashSeed(doc.seed, def.name))() * count) % count;
  const lang = doc.lang;
  const de = lang.toLowerCase().startsWith("de");
  const tokens = doc.tokens();
  const ops = def.build({
    content: parsed.data,
    lang,
    de,
    variant,
    tokens,
    textWidth: listSections(doc)[0]!.textWidth,
    page: { w: listSections(doc)[0]!.page.w, h: listSections(doc)[0]!.page.h },
    line: lineHeightPt(tokens),
    today: formatDate(lang, options.now ?? new Date()),
    L: (german, english) => (de ? german : english),
  });
  const ids = ops.flatMap((o) => (typeof o.id === "string" && o.op.endsWith(".add") ? [o.id.startsWith("kt:") ? o.id : `kt:${o.id}`] : []));
  return { template: def.name, variant, variantName: def.variants[variant]!, ids, ops };
}

/** Catalogue for agents: what each template is, its content schema, its variants and ids. */
export function describeTemplates(): { template: string; aliases: readonly string[]; description: string; variants: readonly string[]; ids: Record<string, string>; content: unknown }[] {
  return TEMPLATES.map((t) => ({
    template: t.name,
    aliases: t.aliases ?? [],
    description: t.description,
    variants: t.variants,
    ids: t.ids,
    content: z.toJSONSchema(t.schema, { io: "input", unrepresentable: "any" }),
  }));
}
