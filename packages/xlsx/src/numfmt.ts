/**
 * Approximate display text of a value under an Excel number format. Used to size columns and
 * for inspection; exact enough for widths (digits, grouping, decimals, percent, literals, dates).
 */
import { serialToDate, numberText } from "./calc.js";
import { isDateFormat } from "./styles.js";

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

function section(code: string, value: number): { fmt: string; negative: boolean } {
  const parts: string[] = [];
  let cur = "";
  let q = false;
  for (let i = 0; i < code.length; i++) {
    const ch = code[i]!;
    if (ch === '"') q = !q;
    if (ch === "\\" && !q) {
      cur += ch + (code[i + 1] ?? "");
      i++;
      continue;
    }
    if (ch === ";" && !q) {
      parts.push(cur);
      cur = "";
    } else cur += ch;
  }
  parts.push(cur);
  if (value < 0 && parts.length > 1) return { fmt: parts[1]!, negative: false };
  if (value === 0 && parts.length > 2) return { fmt: parts[2]!, negative: false };
  return { fmt: parts[0]!, negative: value < 0 };
}

function dateText(serial: number, fmt: string): string {
  const { y, m, d } = serialToDate(Math.floor(serial));
  const secs = Math.round((serial - Math.floor(serial)) * 86400);
  const hh = Math.floor(secs / 3600);
  const mm = Math.floor((secs % 3600) / 60);
  const ss = secs % 60;
  const ampm = /AM\/PM/i.test(fmt);
  const pad = (n: number) => String(n).padStart(2, "0");
  let out = fmt.replace(/\[[^\]]*\]/g, "").replace(/"([^"]*)"/g, "$1").replace(/\\(.)/g, "$1");
  out = out
    .replace(/yyyy/gi, String(y))
    .replace(/yy/gi, String(y).slice(2))
    .replace(/mmmm/gi, MONTHS[m - 1]!)
    .replace(/mmm/gi, MONTHS[m - 1]!.slice(0, 3))
    .replace(/dddd/gi, "Wednesday")
    .replace(/ddd/gi, "Wed")
    .replace(/dd/gi, pad(d))
    .replace(/(?<![a-z])d(?![a-z])/gi, String(d))
    .replace(/hh/gi, pad(ampm ? hh % 12 || 12 : hh))
    .replace(/(?<![a-z])h(?![a-z])/gi, String(ampm ? hh % 12 || 12 : hh))
    .replace(/ss/gi, pad(ss))
    .replace(/mm/gi, (x, i: number, s: string) => (/[hs:]/i.test(s.slice(Math.max(0, i - 3), i + 4).replace(x, "")) ? pad(mm) : pad(m)))
    .replace(/(?<![a-z])m(?![a-z])/gi, String(m))
    .replace(/AM\/PM/gi, hh < 12 ? "AM" : "PM");
  return out;
}

/** Display text of a number under `code` (approximation of Excel's renderer). */
export function formatValue(value: number, code: string): string {
  if (!code || /^general$/i.test(code)) return numberText(value);
  const { fmt, negative } = section(code, value);
  if (isDateFormat(fmt)) return dateText(value, fmt);
  if (fmt === "@") return numberText(value);
  let v = Math.abs(value);
  let body = fmt.replace(/\[[^\]]*\]/g, "");
  const percent = (body.replace(/"[^"]*"/g, "").match(/%/g) ?? []).length;
  v *= 100 ** percent;
  // Thousands scaling: commas right after the last digit placeholder.
  const scale = /[0#?](,+)(?![0#?])/.exec(body.replace(/"[^"]*"/g, ""));
  if (scale) v /= 1000 ** scale[1]!.length;
  const sci = /E[+-]/i.test(body);
  const placeholders = /[0#?][0#?,.]*/.exec(body.replace(/"[^"]*"/g, (s) => "\u0000".repeat(s.length)));
  let numText = "";
  if (sci) numText = v.toExponential(Math.max(0, (/\.([0#]+)/.exec(body)?.[1]?.length ?? 0))).toUpperCase().replace(/E\+?(-?)(\d)$/, "E+$1" + "0$2");
  else if (placeholders) {
    const ph = placeholders[0]!;
    const dot = ph.indexOf(".");
    const decimals = dot < 0 ? 0 : ph.slice(dot + 1).replace(/[^0#?]/g, "").length;
    const group = /[0#?],[0#?]/.test(ph);
    const fixed = v.toFixed(decimals);
    const [int, frac] = fixed.split(".") as [string, string | undefined];
    const intText = group ? int.replace(/\B(?=(\d{3})+(?!\d))/g, ",") : int;
    numText = frac !== undefined ? `${intText}.${frac}` : intText;
  } else numText = "";
  // Replace the placeholder run by the number; keep literal text around it.
  if (placeholders) body = body.slice(0, placeholders.index) + "\u0001" + body.slice(placeholders.index + placeholders[0]!.length);
  body = body
    .replace(/"([^"]*)"/g, "$1")
    .replace(/\\(.)/g, "$1")
    .replace(/_./g, " ")
    .replace(/\*./g, "")
    .replace(/,+(?=\u0001|$)/g, "");
  const out = body.includes("\u0001") ? body.replace("\u0001", numText) : body;
  return negative ? `-${out}` : out;
}
