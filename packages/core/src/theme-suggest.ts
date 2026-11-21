import { listThemes } from "./themes.js";

export type ThemeTone = "bold" | "calm" | "formal" | "playful" | "cinematic";
export type DeckPurpose = "talk" | "handout" | "pitch" | "lesson" | "report";

export interface ThemeSuggestInput {
  topic: string;
  tone?: ThemeTone;
  dark?: boolean;
  purpose?: DeckPurpose;
}

export interface ThemeSuggestion {
  theme: string;
  score: number;
  reason: string;
}

interface KeywordGroup {
  theme: string;
  label: string;
  /** Lower-case keywords, German and English. Words under 5 letters match whole tokens, 5-6 letters also as a prefix, 7+ letters anywhere in a compound. */
  words: readonly string[];
}

const GROUPS: readonly KeywordGroup[] = [
  {
    theme: "terra",
    label: "nature and sustainability",
    words: ["natur", "nature", "umwelt", "environment", "klima", "climate", "nachhaltig", "nachhaltigkeit", "sustainability", "sustainable", "wald", "forest", "energie", "energy", "landwirtschaft", "agriculture", "ökologie", "ecology", "biodiversität", "biodiversity", "co2", "esg", "garten", "garden"],
  },
  {
    theme: "midnight",
    label: "software and product",
    words: ["software", "produkt", "product", "ki", "ai", "app", "apps", "saas", "api", "cloud", "daten", "data", "tech", "technologie", "technology", "plattform", "platform", "entwickler", "developer", "code", "startup", "roadmap", "release"],
  },
  {
    theme: "editorial",
    label: "finance, reporting and law",
    words: ["finanzen", "finance", "financial", "bericht", "report", "quartal", "quarter", "quarterly", "jahresbericht", "annual", "recht", "law", "legal", "bank", "budget", "umsatz", "revenue", "bilanz", "investor", "investoren", "audit", "steuer", "tax", "politik", "policy", "studie", "study"],
  },
  {
    theme: "swiss",
    label: "design and architecture",
    words: ["design", "grafik", "graphic", "typografie", "typography", "architektur", "architecture", "plakat", "poster", "branding", "marken", "brand"],
  },
  {
    theme: "atelier",
    label: "design, craft and minimalism",
    words: ["design", "architektur", "architecture", "industriedesign", "möbel", "furniture", "handwerk", "craft", "minimal", "minimalismus", "minimalism", "interior", "innenarchitektur", "objekt", "atelier", "museum", "ausstellung", "exhibition"],
  },
  {
    theme: "stage",
    label: "keynotes and launches",
    words: ["keynote", "launch", "vorstellung", "unveil", "event", "konferenz", "conference", "bühne", "stage", "ankündigung", "announcement", "premiere"],
  },
  {
    theme: "noir",
    label: "film, history, space and the deep sea",
    words: ["film", "kino", "cinema", "movie", "geschichte", "history", "historisch", "historical", "weltraum", "space", "universum", "universe", "astronomie", "astronomy", "planet", "galaxie", "galaxy", "tiefsee", "ozean", "ocean", "krimi", "crime", "mystery", "dokumentation", "documentary", "krieg", "war"],
  },
  {
    theme: "campus",
    label: "school and university",
    words: ["schule", "school", "referat", "unterricht", "lesson", "klasse", "class", "uni", "universität", "university", "hochschule", "college", "vorlesung", "lecture", "seminar", "studium", "students", "schüler", "studenten", "lernen", "learning", "hausarbeit", "thesis"],
  },
  {
    theme: "gazette",
    label: "history, culture and society",
    words: ["geschichte", "history", "kultur", "culture", "cultural", "literatur", "literature", "kunstgeschichte", "museum", "gesellschaft", "society", "zeitung", "newspaper", "journalismus", "journalism", "roman", "novel", "philosophie", "philosophy", "epoche", "jahrhundert", "century", "antike", "mittelalter"],
  },
  {
    theme: "blueprint",
    label: "engineering and infrastructure",
    words: ["ingenieur", "engineer", "engineering", "technik", "bau", "baustelle", "construction", "maschinenbau", "infrastruktur", "infrastructure", "konstruktion", "physik", "physics", "mechanik", "mechanics", "elektrotechnik", "brücke", "bridge", "statik", "bauplan", "blueprint", "wissenschaft", "science"],
  },
  {
    theme: "pop",
    label: "social media, showcase and marketing",
    words: ["social", "instagram", "tiktok", "linkedin", "viral", "showcase", "marketing", "kampagne", "campaign", "werbung", "advertising", "influencer", "creator", "content", "trend", "morph", "community"],
  },
];

const TONE: Record<ThemeTone, Record<string, number>> = {
  bold: { pop: 3, stage: 2, swiss: 2, midnight: 1 },
  calm: { atelier: 3, gazette: 1, terra: 2, editorial: 1, "editorial-paper": 1 },
  formal: { editorial: 3, gazette: 2, blueprint: 1, swiss: 1, "editorial-paper": 1, atelier: 1 },
  playful: { pop: 3, campus: 2 },
  cinematic: { noir: 3, stage: 2, midnight: 1 },
};

const PURPOSE: Record<DeckPurpose, Record<string, number>> = {
  talk: { stage: 2, noir: 1, pop: 1, midnight: 1 },
  handout: { editorial: 2, gazette: 1, blueprint: 1, swiss: 1, terra: 1, atelier: 1 },
  pitch: { midnight: 2, pop: 1, stage: 1 },
  lesson: { campus: 3, editorial: 1 },
  report: { editorial: 3, blueprint: 1, terra: 1, swiss: 1 },
};

const KEYWORD_POINTS = 3;
/** A wish for a dark or light deck outweighs everything else, but no theme is ever dropped. */
const DARK_POINTS = 20;
/** Without any signal, editorial is the sober default. */
const BASE: Record<string, number> = { editorial: 0.5, "editorial-paper": -0.5 };

function tokens(topic: string): string[] {
  return topic.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean);
}

function matches(token: string, word: string): boolean {
  if (token === word) return true;
  // Mid-length words only as a prefix ("Klimawandel"), long words anywhere ("Jahresbericht"), so "Kandidaten" is not "daten".
  if (word.length >= 7) return token.includes(word);
  return word.length >= 5 && token.startsWith(word);
}

/**
 * Rank all registered themes for a deck topic. Deterministic: the same input always gives the same order.
 * Best match first; ties are broken by theme name.
 */
export function suggestTheme(input: ThemeSuggestInput): ThemeSuggestion[] {
  const toks = tokens(input.topic ?? "");
  const out: ThemeSuggestion[] = [];
  for (const theme of listThemes()) {
    let score = BASE[theme.name] ?? 0;
    const why: string[] = [];
    const hits = new Set<string>();
    let label = "";
    for (const g of GROUPS) {
      if (g.theme !== theme.name) continue;
      for (const w of g.words) if (toks.some((t) => matches(t, w))) hits.add(w);
      label = g.label;
    }
    if (hits.size > 0) {
      score += KEYWORD_POINTS * Math.min(hits.size, 3);
      why.push(`the topic points to ${label} (${[...hits].slice(0, 3).join(", ")})`);
    }
    if (input.tone) {
      const p = TONE[input.tone][theme.name] ?? 0;
      score += p;
      if (p > 0) why.push(`it suits a ${input.tone} tone`);
    }
    if (input.purpose) {
      const p = PURPOSE[input.purpose][theme.name] ?? 0;
      score += p;
      if (p > 0) why.push(`it works for a ${input.purpose}`);
    }
    if (input.dark !== undefined) {
      if (theme.dark === input.dark) {
        score += DARK_POINTS;
        why.push(`it is a ${theme.dark ? "dark" : "light"} theme as asked`);
      } else why.push(`it is ${theme.dark ? "dark" : "light"}, not ${input.dark ? "dark" : "light"} as asked`);
    }
    if (why.length === 0) why.push(theme.name === "editorial" ? "it is the sober default when nothing else matches" : "nothing in the request points to it");
    const sentence = why.join(", and ");
    out.push({ theme: theme.name, score: Math.round(score * 100) / 100, reason: `${theme.label}: ${sentence}.` });
  }
  return out.sort((a, b) => b.score - a.score || a.theme.localeCompare(b.theme));
}
