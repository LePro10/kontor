/** Conditional formatting (incl. x14 data bars) and data validation. */
import { KontorError, mix } from "@kontor/core";
import { NS, h, registerNamespace, type XmlElement } from "@kontor/opc";
import { z } from "zod";
import { rectName, type Rect } from "./addr.js";
import { isoToSerial } from "./cells.js";
import { normalizeFormula } from "./formula.js";
import { op } from "./opdef.js";
import { Color, FormatFields, RangesArg, SheetArg, type FormatArgs } from "./schema.js";
import { basePatch } from "./cells.js";
import type { Sheet } from "./sheet.js";
import { WORKSHEET_ORDER, X14, XM, ensureKid, guid, insertOrdered, kid, kids, mk } from "./sml.js";
import type { Workbook } from "./workbook.js";

registerNamespace("x14", X14);
registerNamespace("xm", XM);

const DATABAR_EXT = "{B025F937-C7B1-47D3-B67F-A62EFF666E3E}";
const SHEET_CF_EXT = "{78C0D931-6437-407d-A8EE-F0AAD7539E65}";

export const ICON_SETS = ["3Arrows", "3ArrowsGray", "3Flags", "3TrafficLights1", "3TrafficLights2", "3Signs", "3Symbols", "3Symbols2", "4Arrows", "4ArrowsGray", "4RedToBlack", "4Rating", "4TrafficLights", "5Arrows", "5ArrowsGray", "5Rating", "5Quarters"] as const;

const Threshold = z.union([z.number(), z.string()]).describe('Number, "=formula", or "p50" for a percentile / "50%" for a percent');

const Rule = z.discriminatedUnion("type", [
  z.strictObject({
    type: z.literal("colorScale"),
    colors: z.array(Color).min(2).max(3).optional().describe("Low, (mid,) high colors; default: a quiet two-color scale from white to accent1"),
    min: Threshold.optional(),
    mid: Threshold.optional(),
    max: Threshold.optional(),
  }),
  z.strictObject({
    type: z.literal("dataBar"),
    color: Color.optional().describe("Bar color (default accent1). Theme roles are lightened so the values stay readable; hex is used as-is."),
    negativeColor: Color.optional(),
    gradient: z.boolean().default(false),
    showValue: z.boolean().default(true),
    min: Threshold.optional(),
    max: Threshold.optional(),
  }),
  z.strictObject({
    type: z.literal("iconSet"),
    icons: z.enum(ICON_SETS).default("3Arrows"),
    thresholds: z.array(z.number()).optional().describe("Percent thresholds for icon 2, 3, … (default evenly spaced)"),
    reverse: z.boolean().optional(),
    showValue: z.boolean().default(true),
  }),
  z.strictObject({ type: z.literal("formula"), formula: z.string().min(1).describe("Relative to the top-left cell of the range, e.g. =$D2>$C2"), format: z.strictObject(FormatFields), stopIfTrue: z.boolean().optional() }),
  z.strictObject({
    type: z.literal("cellIs"),
    operator: z.enum(["greaterThan", "greaterThanOrEqual", "lessThan", "lessThanOrEqual", "equal", "notEqual", "between", "notBetween"]),
    value: z.union([z.number(), z.string()]),
    value2: z.union([z.number(), z.string()]).optional(),
    format: z.strictObject(FormatFields),
  }),
  z.strictObject({ type: z.literal("top"), rank: z.number().int().min(1).default(10), percent: z.boolean().default(false), bottom: z.boolean().default(false), format: z.strictObject(FormatFields) }),
  z.strictObject({ type: z.literal("duplicates"), unique: z.boolean().default(false), format: z.strictObject(FormatFields) }),
]);
type RuleArgs = z.output<typeof Rule>;

function rgbOf(book: Workbook, c: unknown): string {
  // Data bars and scales are written with explicit rgb (theme colors are not supported in every reader here).
  const d = book.designOrDefault();
  const roles: Record<string, string> = { accent1: d.accent1, accent2: d.accent2, accent3: d.accent3, text: d.ink, muted: d.muted, surface: d.surface, white: "#FFFFFF", bg: "#FFFFFF" };
  const input = (typeof c === "object" && c !== null ? (c as { color: string }).color : c) as string;
  const hex = roles[input] ?? input;
  if (!/^#?[0-9a-fA-F]{6}$/.test(hex)) throw new KontorError("invalid_color", `"${input}" is not a color`);
  return "FF" + hex.replace("#", "").toUpperCase();
}

function cfvo(sheet: Sheet, t: string | number | undefined, dflt: "min" | "max" | "percentile50"): XmlElement {
  const doc = sheet.doc;
  if (t === undefined) return dflt === "percentile50" ? mk(doc, "cfvo", { type: "percentile", val: 50 }) : mk(doc, "cfvo", { type: dflt });
  if (typeof t === "number") return mk(doc, "cfvo", { type: "num", val: t });
  if (t.startsWith("=")) return mk(doc, "cfvo", { type: "formula", val: normalizeFormula(t).text });
  if (/^p\d+$/i.test(t)) return mk(doc, "cfvo", { type: "percentile", val: Number(t.slice(1)) });
  if (/^\d+(\.\d+)?%$/.test(t)) return mk(doc, "cfvo", { type: "percent", val: Number(t.slice(0, -1)) });
  if (Number.isFinite(Number(t))) return mk(doc, "cfvo", { type: "num", val: Number(t) });
  throw new KontorError("invalid_args", `threshold "${t}" is not a number, percentile (p50), percent (50%) or formula`);
}

function value(v: string | number): string {
  if (typeof v === "number") return String(v);
  if (v.startsWith("=")) return normalizeFormula(v).text;
  if (Number.isFinite(Number(v))) return v;
  return `"${v.replace(/"/g, '""')}"`;
}

export function addConditionalFormat(book: Workbook, sheet: Sheet, rects: Rect[], rule: RuleArgs): number {
  const root = sheet.edit();
  const doc = sheet.doc;
  const sqref = rects.map((r) => rectName(r)).join(" ");
  let max = 0;
  for (const cf of kids(root, "conditionalFormatting")) for (const r of kids(cf, "cfRule")) max = Math.max(max, Number(r.getAttribute("priority") ?? 0));
  const priority = max + 1;
  const dxf = (f: FormatArgs) => {
    const p = basePatch(book, f);
    const patch: Parameters<typeof book.styles.dxf>[0] = {};
    if (p.font) patch.font = p.font;
    if (p.fill) patch.fill = p.fill;
    if (p.numberFormat) patch.numberFormat = p.numberFormat;
    if (f.border) patch.border = { top: "thin", bottom: "thin", left: "thin", right: "thin" };
    return book.styles.dxf(patch);
  };
  let el: XmlElement;
  switch (rule.type) {
    case "colorScale": {
      const d = book.designOrDefault();
      const colors = (rule.colors ?? ["#FFFFFF", d.accent1]).map((c) => rgbOf(book, c));
      const parts = colors.length === 3 ? [cfvo(sheet, rule.min, "min"), cfvo(sheet, rule.mid, "percentile50"), cfvo(sheet, rule.max, "max")] : [cfvo(sheet, rule.min, "min"), cfvo(sheet, rule.max, "max")];
      el = mk(doc, "cfRule", { type: "colorScale", priority }, mk(doc, "colorScale", null, parts, colors.map((c) => mk(doc, "color", { rgb: c }))));
      break;
    }
    case "dataBar": {
      // Solid bars in a full accent hide dark cell text; role colors get a light tint, explicit hex stays exact.
      const raw = rule.color ?? "accent1";
      const isRole = typeof raw === "string" && !raw.startsWith("#") && !/^[0-9a-fA-F]{6}$/.test(raw);
      const color = isRole ? "FF" + mix(rgbOf(book, raw).slice(2), "FFFFFF", 0.55) : rgbOf(book, raw);
      const id = guid(`${sheet.part}|${sqref}|${priority}`);
      el = mk(
        doc,
        "cfRule",
        { type: "dataBar", priority },
        mk(doc, "dataBar", rule.showValue ? null : { showValue: 0 }, cfvo(sheet, rule.min, "min"), cfvo(sheet, rule.max, "max"), mk(doc, "color", { rgb: color })),
        mk(doc, "extLst", null, extEl(sheet, DATABAR_EXT, h(doc, "x14:id", null, id))),
      );
      // The x14 copy gives Excel's modern look: solid bars, a real axis, a distinct negative color.
      const neg = rgbOf(book, rule.negativeColor ?? "#C0504D");
      const x14rule = h(
        doc,
        "x14:cfRule",
        { type: "dataBar", id },
        h(
          doc,
          "x14:dataBar",
          { minLength: 0, maxLength: 100, gradient: rule.gradient ? 1 : 0, border: 0, negativeBarColorSameAsPositive: 0, axisPosition: "automatic" },
          x14cfvo(sheet, rule.min, "autoMin"),
          x14cfvo(sheet, rule.max, "autoMax"),
          h(doc, "x14:negativeFillColor", { rgb: neg }),
          h(doc, "x14:axisColor", { rgb: "FF000000" }),
        ),
      );
      const container = sheetExt(sheet, SHEET_CF_EXT, "x14:conditionalFormattings");
      container.appendChild(h(doc, "x14:conditionalFormatting", null, x14rule, h(doc, "xm:sqref", null, sqref)));
      break;
    }
    case "iconSet": {
      const n = Number(rule.icons[0]);
      const steps = rule.thresholds ?? Array.from({ length: n - 1 }, (_, i) => Math.round(((i + 1) * 100) / n));
      if (steps.length !== n - 1) throw new KontorError("invalid_args", `${rule.icons} needs ${n - 1} thresholds`);
      const vos = [mk(doc, "cfvo", { type: "percent", val: 0 }), ...steps.map((s) => mk(doc, "cfvo", { type: "percent", val: s }))];
      el = mk(doc, "cfRule", { type: "iconSet", priority }, mk(doc, "iconSet", { iconSet: rule.icons, showValue: rule.showValue ? undefined : 0, reverse: rule.reverse ? 1 : undefined }, vos));
      break;
    }
    case "formula":
      el = mk(doc, "cfRule", { type: "expression", dxfId: dxf(rule.format as FormatArgs), priority, stopIfTrue: rule.stopIfTrue ? 1 : undefined }, mk(doc, "formula", null, normalizeFormula(rule.formula).text));
      break;
    case "cellIs": {
      const between = rule.operator === "between" || rule.operator === "notBetween";
      if (between && rule.value2 === undefined) throw new KontorError("invalid_args", `${rule.operator} needs value and value2`);
      el = mk(doc, "cfRule", { type: "cellIs", dxfId: dxf(rule.format as FormatArgs), priority, operator: rule.operator }, mk(doc, "formula", null, value(rule.value)), between ? mk(doc, "formula", null, value(rule.value2!)) : null);
      break;
    }
    case "top":
      el = mk(doc, "cfRule", { type: "top10", dxfId: dxf(rule.format as FormatArgs), priority, rank: rule.rank, percent: rule.percent ? 1 : undefined, bottom: rule.bottom ? 1 : undefined });
      break;
    case "duplicates":
      el = mk(doc, "cfRule", { type: rule.unique ? "uniqueValues" : "duplicateValues", dxfId: dxf(rule.format as FormatArgs), priority });
      break;
  }
  const cf = mk(doc, "conditionalFormatting", { sqref }, el);
  insertOrdered(root, cf, WORKSHEET_ORDER);
  return priority;
}

function x14cfvo(sheet: Sheet, t: string | number | undefined, auto: "autoMin" | "autoMax"): XmlElement {
  const doc = sheet.doc;
  if (t === undefined) return h(doc, "x14:cfvo", { type: auto });
  const base = cfvo(sheet, t, "min");
  const type = base.getAttribute("type")!;
  return h(doc, "x14:cfvo", { type }, h(doc, "xm:f", null, base.getAttribute("val") ?? "0"));
}

function extEl(sheet: Sheet, uri: string, ...content: XmlElement[]): XmlElement {
  const doc = sheet.doc;
  const ext = mk(doc, "ext", { uri });
  ext.setAttributeNS(NS.xmlns, "xmlns:x14", X14);
  for (const c of content) ext.appendChild(c);
  return ext;
}

/** The container element of a worksheet-level x14 extension, created on demand. */
function sheetExt(sheet: Sheet, uri: string, container: string): XmlElement {
  const root = sheet.edit();
  const doc = sheet.doc;
  const extLst = ensureKid(root, "extLst", WORKSHEET_ORDER);
  let ext = kids(extLst, "ext").find((e) => e.getAttribute("uri") === uri);
  if (!ext) {
    ext = extEl(sheet, uri);
    // Excel orders known extensions; conditional formats come before data validations.
    const before = uri === SHEET_CF_EXT ? kids(extLst, "ext")[0] ?? null : null;
    extLst.insertBefore(ext, before);
  }
  let c = Array.from(ext.childNodes).find((n) => n.nodeType === 1 && (n as XmlElement).localName === container.split(":")[1]) as XmlElement | undefined;
  if (!c) {
    c = h(doc, container);
    ext.appendChild(c);
  }
  if (!c.lookupNamespaceURI("xm")) c.setAttributeNS(NS.xmlns, "xmlns:xm", XM);
  return c;
}

export function clearConditionalFormats(sheet: Sheet, rects: Rect[] | null): number {
  const root = sheet.root;
  let n = 0;
  const hit = (sq: string) => rects === null || rects.some((r) => sq.split(/\s+/).some((p) => p === rectName(r)));
  const ids = new Set<string>();
  for (const cf of kids(root, "conditionalFormatting")) {
    if (!hit(cf.getAttribute("sqref") ?? "")) continue;
    sheet.edit();
    for (const r of kids(cf, "cfRule")) for (const id of Array.from(r.getElementsByTagNameNS(X14, "id"))) ids.add((id as XmlElement).textContent ?? "");
    root.removeChild(cf);
    n++;
  }
  if (ids.size) {
    for (const r of Array.from(root.getElementsByTagNameNS(X14, "cfRule"))) {
      const el = r as XmlElement;
      if (ids.has(el.getAttribute("id") ?? "")) {
        const holder = el.parentNode as XmlElement;
        holder.parentNode?.removeChild(holder);
      }
    }
  }
  return n;
}

// ── data validation ─────────────────────────────────────────────────────────

const Validation = {
  type: z.enum(["list", "whole", "decimal", "date", "textLength", "custom"]),
  values: z.array(z.union([z.string(), z.number()])).optional().describe("Dropdown entries for type list"),
  source: z.string().optional().describe('Range with the dropdown entries for type list, e.g. "Lists!A2:A10" or a name'),
  operator: z.enum(["between", "notBetween", "equal", "notEqual", "greaterThan", "greaterThanOrEqual", "lessThan", "lessThanOrEqual"]).optional(),
  min: z.union([z.number(), z.string()]).optional().describe("Number, ISO date for type date, or =formula"),
  max: z.union([z.number(), z.string()]).optional(),
  formula: z.string().optional().describe("For type custom: =formula that must be TRUE"),
  allowBlank: z.boolean().default(true),
  prompt: z.string().max(255).optional().describe("Input message shown when the cell is selected"),
  promptTitle: z.string().max(32).optional(),
  error: z.string().max(255).optional().describe("Error message for invalid input"),
  errorTitle: z.string().max(32).optional(),
  errorStyle: z.enum(["stop", "warning", "information"]).default("stop"),
};

function bound(type: string, v: string | number): string {
  if (typeof v === "number") return String(v);
  if (v.startsWith("=")) return normalizeFormula(v).text;
  if (type === "date") {
    const d = isoToSerial(v);
    if (!d) throw new KontorError("invalid_args", `"${v}" is not an ISO date`);
    return String(d.serial);
  }
  if (!Number.isFinite(Number(v))) throw new KontorError("invalid_args", `"${v}" is not a number`);
  return v;
}

export function addValidation(book: Workbook, sheet: Sheet, rects: Rect[], a: z.output<z.ZodObject<typeof Validation>>): void {
  const doc = sheet.doc;
  let f1: string | null = null;
  let f2: string | null = null;
  let operator = a.operator;
  if (a.type === "list") {
    if (a.source) {
      const t = a.source.replace(/^=/, "");
      const { sheet: s, rect } = book.range(t, sheet.name);
      f1 = s.part === sheet.part ? rectName(rect, true) : `${book.quoted(s.name)}!${rectName(rect, true)}`;
      operator = undefined;
    } else if (a.values?.length) {
      const text = a.values.map(String).join(",");
      if (a.values.some((v) => String(v).includes(","))) throw new KontorError("invalid_args", "list entries cannot contain commas", 'Put the entries in cells and use "source".');
      if (text.length > 255) throw new KontorError("invalid_args", "the dropdown list is longer than 255 characters", 'Put the entries in cells and use "source".');
      f1 = `"${text.replace(/"/g, '""')}"`;
    } else throw new KontorError("invalid_args", 'type list needs "values" or "source"');
  } else if (a.type === "custom") {
    if (!a.formula) throw new KontorError("invalid_args", 'type custom needs "formula"');
    f1 = normalizeFormula(a.formula).text;
  } else {
    operator ??= a.min !== undefined && a.max !== undefined ? "between" : a.min !== undefined ? "greaterThanOrEqual" : "lessThanOrEqual";
    const between = operator === "between" || operator === "notBetween";
    const first = between || operator.startsWith("greater") ? a.min : a.max ?? a.min;
    if (first === undefined) throw new KontorError("invalid_args", `type ${a.type} needs min and/or max`);
    f1 = bound(a.type, first);
    if (between) {
      if (a.max === undefined) throw new KontorError("invalid_args", `${operator} needs min and max`);
      f2 = bound(a.type, a.max);
    }
  }
  const root = sheet.edit();
  const dvs = ensureKid(root, "dataValidations", WORKSHEET_ORDER);
  const el = mk(
    doc,
    "dataValidation",
    {
      type: a.type,
      errorStyle: a.errorStyle === "stop" ? undefined : a.errorStyle,
      operator: operator && operator !== "between" ? operator : undefined,
      allowBlank: a.allowBlank ? 1 : undefined,
      showInputMessage: 1,
      showErrorMessage: 1,
      errorTitle: a.errorTitle,
      error: a.error,
      promptTitle: a.promptTitle,
      prompt: a.prompt,
      sqref: rects.map((r) => rectName(r)).join(" "),
    },
    mk(doc, "formula1", null, f1),
    f2 !== null ? mk(doc, "formula2", null, f2) : null,
  );
  dvs.appendChild(el);
  dvs.setAttribute("count", String(kids(dvs, "dataValidation").length));
}

export const ruleOps = [
  op({
    name: "conditionalFormat.add",
    description:
      "Add a conditional format to ranges: colorScale, dataBar (Excel 2010 look via x14), iconSet, formula (e.g. Gantt bars: =AND(E$1>=$C2,E$1<=$D2)), cellIs, top, duplicates. Formula rules are relative to the top-left cell.",
    schema: z.strictObject({ range: RangesArg, sheet: SheetArg, rule: Rule }),
    apply(ctx, a) {
      const list = (Array.isArray(a.range) ? a.range : [a.range]).map((r) => ctx.doc.range(r, a.sheet));
      const sheet = list[0]!.sheet;
      if (list.some((x) => x.sheet.part !== sheet.part)) throw new KontorError("invalid_args", "all ranges of one conditional format must be on the same sheet");
      const priority = addConditionalFormat(ctx.doc, sheet, list.map((x) => x.rect), a.rule);
      return { sheet: sheet.name, range: list.map((x) => rectName(x.rect)).join(" "), type: a.rule.type, priority };
    },
  }),
  op({
    name: "conditionalFormat.clear",
    description: "Remove conditional formats: those applied exactly to the given ranges, or all of the sheet.",
    schema: z.strictObject({ range: RangesArg.optional(), sheet: SheetArg }),
    apply(ctx, a) {
      if (a.range === undefined) {
        const sheet = ctx.doc.sheet(a.sheet);
        return { sheet: sheet.name, removed: clearConditionalFormats(sheet, null) };
      }
      const list = (Array.isArray(a.range) ? a.range : [a.range]).map((r) => ctx.doc.range(r, a.sheet));
      return { sheet: list[0]!.sheet.name, removed: clearConditionalFormats(list[0]!.sheet, list.map((x) => x.rect)) };
    },
  }),
  op({
    name: "validation.add",
    description: 'Restrict input: dropdown list (values or source range), whole/decimal number range, date range, text length or custom formula. Pair it with style "Input" so people see where to type.',
    schema: z.strictObject({ range: RangesArg, sheet: SheetArg, ...Validation }),
    apply(ctx, a) {
      const list = (Array.isArray(a.range) ? a.range : [a.range]).map((r) => ctx.doc.range(r, a.sheet));
      const sheet = list[0]!.sheet;
      addValidation(ctx.doc, sheet, list.map((x) => x.rect), a);
      return { sheet: sheet.name, range: list.map((x) => rectName(x.rect)).join(" "), type: a.type };
    },
  }),
];

