/**
 * Workbook design tokens derived from a Kontor theme. Spreadsheets always sit on a white
 * canvas (dark themes keep their accents but darken them for contrast on white), use the
 * theme's body font for cells and reserve the heading font for titles.
 */
import { contrastRatio, getTheme, KontorError, listThemes, mix, type Theme } from "@kontor/core";

export interface BookDesign {
  theme: Theme;
  /** Cell font and size (pt). */
  font: string;
  headingFont: string;
  size: number;
  ink: string;
  muted: string;
  accent1: string;
  accent2: string;
  accent3: string;
  /** Light neutral band used for headers and outputs. */
  surface: string;
  /** Thin rule color. */
  line: string;
  /** Input cells: ink and a very light fill of the same hue. */
  inputInk: string;
  inputFill: string;
}

/** Darken (towards ink) until the color reaches `min` contrast on white. */
function onWhite(color: string, min: number, ink = "#000000"): string {
  let c = color;
  for (let i = 0; i < 12 && contrastRatio(c, "#FFFFFF") < min; i++) c = mix(c, ink, 0.18);
  return c;
}

const INPUT_HUE: Record<string, string> = {
  // Inputs follow the analyst convention (blue-ish ink); per theme a hue that sits well with its accents.
  editorial: "#0F4C5C",
  swiss: "#1F4FA8",
  midnight: "#3651B8",
  terra: "#4D6A3F",
};

export function bookDesign(themeName = "swiss"): BookDesign {
  const theme = getTheme(themeName);
  if (!theme) throw new KontorError("unknown_theme", `unknown theme "${themeName}"`, `Known themes: ${listThemes().map((t) => t.name).join(", ")}`);
  const c = theme.colors;
  const ink = theme.dark ? onWhite(c.bg, 12) : c.text;
  const muted = theme.dark ? onWhite(c.muted, 4.6, ink) : onWhite(c.muted, 4.6, ink);
  const accent = (x: string) => onWhite(x, 3.2, ink);
  const surface = theme.dark ? mix(c.accent2, "#FFFFFF", 0.9) : mix(c.surface, "#FFFFFF", 0.35);
  const inputInk = onWhite(INPUT_HUE[theme.name] ?? accent(c.accent1), 6, ink);
  // Calibri is drawn smaller than Arial or Georgia at the same size.
  const size = /calibri/i.test(theme.fonts.body) ? 11 : 10;
  return {
    theme,
    font: theme.fonts.body,
    headingFont: theme.fonts.heading,
    size,
    ink,
    muted,
    accent1: accent(c.accent1),
    accent2: accent(c.accent2),
    accent3: accent(c.accent3),
    surface,
    line: mix(ink, "#FFFFFF", 0.72),
    inputInk,
    inputFill: mix(inputInk, "#FFFFFF", 0.9),
  };
}

/** Theme color slots of the workbook theme part, in clrScheme order. */
export function schemeOf(d: BookDesign): Record<string, string> {
  const hex = (x: string) => x.replace("#", "").toUpperCase();
  return {
    dk1: hex(d.ink),
    lt1: "FFFFFF",
    dk2: hex(d.muted),
    lt2: hex(d.surface),
    accent1: hex(d.accent1),
    accent2: hex(d.accent2),
    accent3: hex(d.accent3),
    accent4: hex(mix(d.accent1, "#FFFFFF", 0.4)),
    accent5: hex(mix(d.accent2, "#FFFFFF", 0.4)),
    accent6: hex(mix(d.accent3, "#FFFFFF", 0.4)),
    hlink: hex(d.accent1),
    folHlink: hex(d.muted),
  };
}

/** Role names agents may use instead of hex colors, mapped to SpreadsheetML theme indexes. */
export const ROLE_THEME_INDEX: Record<string, number> = {
  bg: 0,
  white: 0,
  text: 1,
  ink: 1,
  surface: 2,
  muted: 3,
  accent1: 4,
  accent2: 5,
  accent3: 6,
  accent4: 7,
  accent5: 8,
  accent6: 9,
};

// ── locale-dependent number formats ─────────────────────────────────────────

export interface LocaleFormats {
  currency: string;
  date: string;
  datetime: string;
  time: string;
}

const LOCALES: Record<string, { symbol: string; after: boolean; date: string; time: string; currency: string }> = {
  "en-US": { symbol: "$", after: false, date: "m/d/yyyy", time: "h:mm AM/PM", currency: "USD" },
  "en-GB": { symbol: "£", after: false, date: "dd/mm/yyyy", time: "hh:mm", currency: "GBP" },
  "en-IE": { symbol: "€", after: false, date: "dd/mm/yyyy", time: "hh:mm", currency: "EUR" },
  "de-DE": { symbol: "€", after: true, date: "dd.mm.yyyy", time: "hh:mm", currency: "EUR" },
  "de-AT": { symbol: "€", after: true, date: "dd.mm.yyyy", time: "hh:mm", currency: "EUR" },
  "de-CH": { symbol: "CHF", after: false, date: "dd.mm.yyyy", time: "hh:mm", currency: "CHF" },
  "fr-FR": { symbol: "€", after: true, date: "dd/mm/yyyy", time: "hh:mm", currency: "EUR" },
  "fr-CH": { symbol: "CHF", after: false, date: "dd.mm.yyyy", time: "hh:mm", currency: "CHF" },
  "es-ES": { symbol: "€", after: true, date: "dd/mm/yyyy", time: "hh:mm", currency: "EUR" },
  "it-IT": { symbol: "€", after: true, date: "dd/mm/yyyy", time: "hh:mm", currency: "EUR" },
  "nl-NL": { symbol: "€", after: false, date: "dd-mm-yyyy", time: "hh:mm", currency: "EUR" },
  "ja-JP": { symbol: "¥", after: false, date: "yyyy/mm/dd", time: "hh:mm", currency: "JPY" },
  "sv-SE": { symbol: "kr", after: true, date: "yyyy-mm-dd", time: "hh:mm", currency: "SEK" },
};

const SYMBOLS: Record<string, string> = { USD: "$", EUR: "€", GBP: "£", CHF: "CHF", JPY: "¥", SEK: "kr", NOK: "kr", DKK: "kr", PLN: "zł", CAD: "$", AUD: "$" };

export function localeFormats(locale: string, currency?: string): LocaleFormats & { currencyCode: string } {
  const base = LOCALES[locale] ?? LOCALES[Object.keys(LOCALES).find((k) => k.startsWith(locale.slice(0, 2))) ?? "en-US"]!;
  const code = currency ?? base.currency;
  const symbol = SYMBOLS[code] ?? code;
  const quoted = `"${symbol}"`;
  const after = currency && currency !== base.currency ? symbol.length > 1 : base.after;
  const sep = symbol.length > 1 || after ? " " : "";
  const pos = after ? `#,##0.00${sep}${quoted}` : `${quoted}${sep}#,##0.00`;
  const neg = after ? `-#,##0.00${sep}${quoted}` : `-${quoted}${sep}#,##0.00`;
  return { currency: `${pos};${neg}`, date: base.date, datetime: `${base.date} ${base.time}`, time: base.time, currencyCode: code };
}

/** Named number formats; anything else is taken as a raw Excel format code. */
export function presetFormat(name: string, locale: string, currency?: string): string | null {
  const f = localeFormats(locale, currency);
  const cur0 = f.currency.replace(/\.00/g, "");
  switch (name) {
    case "general":
      return "General";
    case "integer":
      return "#,##0";
    case "decimal":
      return "#,##0.00";
    case "decimal1":
      return "#,##0.0";
    case "percent":
      return "0%";
    case "percent1":
      return "0.0%";
    case "currency":
      return f.currency;
    case "currency0":
      return cur0;
    case "accounting":
      return `#,##0.00_);(#,##0.00);"–"_)`;
    case "accounting0":
      return `#,##0_);(#,##0);"–"_)`;
    case "thousands":
      return `#,##0,"k"`;
    case "millions":
      return `#,##0.0,,"M"`;
    case "date":
      return f.date;
    case "datetime":
      return f.datetime;
    case "time":
      return f.time;
    case "month":
      return "mmm yyyy";
    case "text":
      return "@";
    default:
      return null;
  }
}

export const PRESET_FORMATS = ["general", "integer", "decimal", "decimal1", "percent", "percent1", "currency", "currency0", "accounting", "accounting0", "thousands", "millions", "date", "datetime", "time", "month", "text"] as const;
