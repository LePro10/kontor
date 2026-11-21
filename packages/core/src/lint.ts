/** Lint framework: rules inspect a document and report findings an agent can act on. */
export type Severity = "error" | "warning" | "info";

export interface Finding {
  severity: Severity;
  rule: string;
  /** Stable id of the offending object (e.g. "kt:s2.title") when there is one. */
  target?: string;
  /** 1-based slide/page number when applicable. */
  slide?: number;
  message: string;
  /** Concrete suggestion for how to fix it. */
  fix?: string;
}

export type Report = (finding: Omit<Finding, "rule">) => void;

export interface LintRule<D> {
  name: string;
  description: string;
  /** `options` holds the per-rule thresholds from `LintOptions.rules[name]`. */
  check(doc: D, report: Report, options?: RuleOptions): void;
}

/** Thresholds of one rule (documented defaults apply to every key left out). */
export type RuleOptions = Readonly<Record<string, unknown>>;

export interface LintOptions {
  /** Rule names to skip. */
  disable?: readonly string[];
  /** If set, only these rules run. */
  only?: readonly string[];
  /** Per-rule thresholds, e.g. `{ "type-scale": { maxSizes: 9 } }`. */
  rules?: Readonly<Record<string, RuleOptions>>;
}

const ORDER: Record<Severity, number> = { error: 0, warning: 1, info: 2 };

export function runLint<D>(doc: D, rules: readonly LintRule<D>[], options: LintOptions = {}): Finding[] {
  const findings: Finding[] = [];
  for (const rule of rules) {
    if (options.disable?.includes(rule.name)) continue;
    if (options.only && !options.only.includes(rule.name)) continue;
    rule.check(doc, (f) => findings.push({ ...f, rule: rule.name }), options.rules?.[rule.name]);
  }
  return findings.sort((a, b) => (a.slide ?? 0) - (b.slide ?? 0) || ORDER[a.severity] - ORDER[b.severity]);
}

/**
 * Stock phrases that make text read as machine-written. Deliberately short and high-precision:
 * a linter that cries wolf gets disabled.
 */
const AI_PHRASES: readonly RegExp[] = [
  /\bdelv(e|es|ing)\b/i,
  /\bunlock(s|ing)? (the )?(full )?(power|potential)\b/i,
  /\bin today'?s (fast-paced|digital|ever-changing|ever-evolving|modern) (world|landscape|age|era)\b/i,
  /\b(harness|unleash)(es|ing)? the (full )?(power|potential)\b/i,
  /\bgame[- ]chang(er|ing)\b/i,
  /\b(rich )?tapestry\b/i,
  /\btestament to\b/i,
  /\bnavigat(e|ing) the (complex|ever-changing|evolving)? ?(landscape|world|complexities)\b/i,
  /\bembark(s|ing)? on a journey\b/i,
  /\bit'?s (important|worth) (to note|noting)\b/i,
  /\bin conclusion\b/i,
  /\bseamless(ly)? integrat/i,
  /\bcutting[- ]edge\b/i,
  /\btake (it|your \w+) to the next level\b/i,
  /\blook no further\b/i,
  /\bsupercharge\b/i,
  /\brevolutioni[sz]e(s|d)? the way\b/i,
  /\bin der heutigen schnelllebigen (welt|zeit)\b/i,
  /\btauchen wir (tief )?ein\b/i,
  /\bauf das nächste level\b/i,
  /\bentfessel[nt]? (sie )?(das|die) (volle )?(potenzial|kraft)\b/i,
  /\bleverag(e|es|ed|ing)\b/i,
  /\bseamless(ly)?\b/i,
  /\bunlock(s|ed|ing)?\b/i,
  /\brevolutioni[sz](e|es|ed|ing)\b/i,
  // German: lookarounds instead of \b, which does not know umlauts.
  /(?<![\p{L}])nahtlos(e[nmrs]?)?(?![\p{L}])/iu,
  /(?<![\p{L}])ganzheitlich(e[nmrs]?)?(?![\p{L}])/iu,
  /(?<![\p{L}])maßgeschneidert(e[nmrs]?)?(?![\p{L}])/iu,
  /(?<![\p{L}])zukunftsweisend(e[nmrs]?)?(?![\p{L}])/iu,
  /(?<![\p{L}])bahnbrechend(e[nmrs]?)?(?![\p{L}])/iu,
  /(?<![\p{L}])revolutionär(e[nmrs]?)?(?![\p{L}])/iu,
  /(?<![\p{L}])in der heutigen (digitalen |modernen )?(welt|zeit)(?![\p{L}])/iu,
  /(?<![\p{L}])(volles?|vollen) potenzial(?![\p{L}])/iu,
  /(?<![\p{L}])es ist wichtig zu (beachten|erwähnen)(?![\p{L}])/iu,
  /(?<![\p{L}])zusammenfassend lässt sich sagen(?![\p{L}])/iu,
  /(?<![\p{L}])spannende reise(?![\p{L}])/iu,
  /(?<![\p{L}])innovative lösungen(?![\p{L}])/iu,
  /(?<![\p{L}])game[- ]?changer(?![\p{L}])/iu,
  /(?<![\p{L}])synergien (nutzen|heben)(?![\p{L}])/iu,
];

/** Return the stock phrases found in `text` (as written). */
export function findStockPhrases(text: string): string[] {
  const spans: { start: number; end: number; text: string }[] = [];
  for (const re of AI_PHRASES) {
    const m = re.exec(text);
    if (m) spans.push({ start: m.index, end: m.index + m[0].length, text: m[0] });
  }
  // A phrase inside a longer hit ("unlock" in "unlock the power") is the same finding.
  return spans.filter((a, i) => !spans.some((b, j) => j !== i && b.start <= a.start && b.end >= a.end && (b.end - b.start > a.end - a.start || (b.end - b.start === a.end - a.start && j < i)))).map((s) => s.text);
}

const EMOJI_START = /^\s*(\p{Extended_Pictographic}|\p{Regional_Indicator})/u;

/** True when a paragraph uses an emoji as its bullet/lead-in. */
export function startsWithEmoji(text: string): boolean {
  return EMOJI_START.test(text) && !/^\s*[0-9#*©®™]/.test(text);
}

export function countWords(text: string): number {
  const m = text.trim().match(/[\p{L}\p{N}][\p{L}\p{N}'’.-]*/gu);
  return m ? m.length : 0;
}

// ── Anti-slop helpers: text patterns (used by the deck lint rules) ──────────

/** Sentences ending in . ! or ?; a sentence has at most `maxWords` words in a "staccato". */
function sentences(text: string): string[] {
  return text.match(/[^.!?\n]+[.!?]+/g) ?? [];
}

/** True when three consecutive sentences have at most `maxWords` words each ("Open a deck. Change one thing. Diff the file."). */
export function hasStaccatoTriple(text: string, maxWords = 4): boolean {
  let run = 0;
  for (const s of sentences(text)) {
    const n = countWords(s);
    run = n >= 1 && n <= maxWords ? run + 1 : 0;
    if (run >= 3) return true;
  }
  return false;
}

/** True when a title is a list of three or more comma-separated short members ("Questions, objections, things we should not remove"). */
export function isCommaTriple(title: string, maxWordsPerMember = 6): boolean {
  const parts = title.replace(/[.!?]+$/, "").split(",").map((p) => p.trim());
  return parts.length >= 3 && parts.every((p) => p !== "" && countWords(p) <= maxWordsPerMember);
}

/** True for an em or en dash set without spaces between two words ("room—but"). Number ranges (2020–2024) are fine. */
export function hasUnspacedDash(title: string): boolean {
  return /[\p{L}][—–][\p{L}]/u.test(title);
}

const NUMBER_WORDS = "two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|zwei|drei|vier|fünf|sechs|sieben|acht|neun|zehn|elf|zwölf";
const NUMBER_TITLE = new RegExp(`^(${NUMBER_WORDS})\\s+\\p{L}`, "iu");

/** Title pattern T2: starts with a number word followed by a noun ("Three rules for removing things"). */
export function startsWithNumberWord(title: string): boolean {
  return NUMBER_TITLE.test(title.trim());
}

/** Title pattern T2: two comma-separated parts of equal length ("Faster deploys, quieter nights"). */
export function isParallelPair(title: string): boolean {
  const parts = title.replace(/[.!?]+$/, "").split(",").map((p) => p.trim());
  if (parts.length !== 2) return false;
  const [a, b] = [countWords(parts[0]!), countWords(parts[1]!)];
  return a >= 1 && a === b && a <= 4;
}

/** Closing-slide clichés (T4). */
export const CLOSING_CLICHE = /^\s*(questions|thank you|thanks|fragen|danke|vielen dank)\b/i;

/**
 * Words that name the type of a slide instead of saying something (V1). A kicker with one of these
 * is an error. English and German.
 */
export const SLIDE_TYPE_WORDS: readonly string[] = [
  "timeline", "roadmap", "overview", "agenda", "thesis", "outcome", "outcomes", "method", "methods", "pipeline", "detail", "details",
  "summary", "next", "next steps", "thank you", "questions", "intro", "introduction", "conclusion", "results", "background", "problem",
  "solution", "quote", "chart", "data", "numbers", "key figures", "headline numbers", "highlights", "process", "comparison", "why", "how it works",
  "decision", "rollout", "ask", "recap", "takeaways", "context", "vision", "goals", "plan",
  "zeitstrahl", "übersicht", "these", "ergebnis", "ergebnisse", "methode", "fazit", "zusammenfassung", "nächste schritte", "einleitung",
  "hintergrund", "lösung", "zitat", "zahlen", "kennzahlen", "ablauf", "vergleich", "entscheidung", "danke", "fragen", "ausblick", "ziele", "kontext",
];

/** True when `text` (a kicker label) is a slide-type word, ignoring case, numbering ("05 —") and punctuation. */
export function isSlideTypeWord(text: string): boolean {
  const t = text
    .toLowerCase()
    .replace(/^[\s\d.\-–—:]+/, "")
    .replace(/[^\p{L}\s]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
  return t !== "" && SLIDE_TYPE_WORDS.includes(t);
}

const EN_VERBS = new Set(
  ("is are was were be been being am has have had do does did can could will would shall should may might must " +
    "grow grew grows grown fall fell falls fallen rise rose rises risen drop drops dropped cut cuts drive drives drove driven " +
    "ship ships shipped need needs make makes made show shows showed shown give gives gave take takes took build builds built " +
    "run runs ran keep keeps kept turn turns turned stay stays stayed become becomes became beat beats beaten win wins won lose loses lost " +
    "reduce reduces reduced increase increases increased improve improves improved decline declines declined shrink shrinks shrank " +
    "cost costs save saves saved pay pays paid break breaks broke fix fixes fixed move moves moved ask asks want wants wanted " +
    "let lets get gets got use uses used help helps helped mean means meant matter matters work works worked fail fails failed " +
    "remove removes removed add adds added change changes changed start starts started stop stops stopped end ends ended " +
    "reach reaches reached follow follows followed come comes came glow glows plug plugs carry carries carried hold holds held " +
    "bring brings brought meet meets met serve serves served pass passes passed draw draws drew lie lies lay stand stands stood " +
    "go goes went see sees saw say says said find finds found leave leaves left exceed exceeds exceeded miss misses missed " +
    "double doubles doubled halve halves halved").split(/\s+/),
);
const EN_SUBJECTS = new Set(["it", "this", "that", "which", "who", "what", "he", "she", "nothing", "everything", "one", "ai", "everyone", "nobody", "design", "code", "data"]);
const DE_VERBS = new Set(
  ("ist sind war waren sei seien bin bist seid wird werden wurde wurden worden hat haben hatte hatten kann können konnte muss müssen musste " +
    "soll sollen sollte will wollen darf dürfen bleibt bleiben blieb steigt steigen stieg sinkt sinken sank wächst wachsen wuchs fällt fallen fiel " +
    "zeigt zeigen zeigte braucht brauchen gibt geben gab macht machen machte kostet kosten spart sparen läuft laufen lief reicht reichen " +
    "bringt bringen brachte nimmt nehmen nahm liegt liegen lag steht stehen stand geht gehen ging kommt kommen kam senkt senken erhöht erhöhen " +
    "ersetzt ersetzen schafft schaffen löst lösen verändert verändern bedeutet bedeuten hilft helfen entscheidet entscheiden zählt zählen " +
    "reduziert reduzieren verbessert verbessern liefert liefern").split(/\s+/),
);
const DE_HINT = /[äöüß]|\b(der|die|das|und|nicht|mit|für|von|im|zu|wir|ist|sind|ein|eine)\b/i;
const DE_NOT_VERB_PREFIX = /^(ein|kein|mein|dein|sein|ihr|unser|euer|dies|jed|all|viel|manch|welch|solch|d[eiu])/;

/**
 * Heuristic: does a title contain a verb? A word list of common auxiliaries and verbs (English and
 * German) plus suffix rules: English -ed / -ing after the first word, -s after a singular subject word
 * ("What ships"); German lower-case words ending in -t, -te, -en, -ten after the first word (German nouns are
 * capitalized). It can be wrong in both directions, which is why the title rules only warn and never error.
 * `lang`: "de", "en"; anything else is detected from the text.
 */
export function titleHasVerb(title: string, lang?: string): boolean {
  const words = title.match(/[\p{L}][\p{L}'’-]*/gu) ?? [];
  if (words.length === 0) return false;
  const german = lang === "de" ? true : lang === "en" ? false : DE_HINT.test(title);
  for (let i = 0; i < words.length; i++) {
    const w = words[i]!;
    const lower = w.toLowerCase();
    if (EN_VERBS.has(lower) || DE_VERBS.has(lower)) return true;
    if (i === 0) continue;
    if (!german) {
      if (lower.length > 4 && lower.endsWith("ed")) return true;
      if (lower.length > 5 && lower.endsWith("ing")) return true;
      if (lower.length > 3 && lower.endsWith("s") && EN_SUBJECTS.has(words[i - 1]!.toLowerCase())) return true;
    } else if (w === lower && lower.length >= 4 && /(t|te|en|ten)$/.test(lower) && !DE_NOT_VERB_PREFIX.test(lower)) return true;
  }
  return false;
}
