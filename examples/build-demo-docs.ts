/**
 * Builds demo documents into ./out - a report, a letter, an offer, an invoice, a memo, meeting
 * notes, a CV and a draft in review (comments, tracked changes). Each one is made only of JSON operations that an agent could send.
 * The report's cover photograph is real: it comes from Wikimedia Commons (no key needed), is pinned by
 * { provider, id } and cached under .tmp/images-cache, so a second run (or KONTOR_OFFLINE=1) needs no network.
 * The organisations, people and figures are invented.
 * Run: pnpm build && node examples/dist/build-demo-docs.js
 */
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { Document, execute, lintDocument } from "@kontor/docx";
import { ImageCache, commons, fetchImage, openverse } from "@kontor/images";

type Op = Record<string, unknown>;

/** Repository root = the nearest parent directory that holds pnpm-workspace.yaml. */
function repoRoot(): string {
  let dir = dirname(fileURLToPath(import.meta.url));
  while (!existsSync(resolve(dir, "pnpm-workspace.yaml")) && dirname(dir) !== dir) dir = dirname(dir);
  return dir;
}

const outDir = resolve(repoRoot(), "out");
const cache = new ImageCache(resolve(repoRoot(), ".tmp/images-cache"));
// Keyless providers only. KONTOR_OFFLINE=1 builds from the cache alone.
const providers = process.env.KONTOR_OFFLINE ? [] : [openverse(), commons()];

/** A pinned picture from the cache (or the provider), with its credit line. */
async function photo(provider: string, id: string): Promise<{ src: string; credit: string }> {
  const r = await fetchImage(providers, { provider, id }, { cache, maxWidth: 2400 });
  const c = r.credit;
  // "CC BY-SA 4.0" with its version, as the provider's attribution text names it.
  const license = /\b(CC0|CC [A-Z-]+ \d\.\d|Public Domain)\b/i.exec(c.text)?.[1] ?? (c.license ?? "").toUpperCase();
  return { src: r.path, credit: `${c.creator ? `${c.creator}, ` : ""}${license}, ${provider === "commons" ? "Wikimedia Commons" : provider}` };
}

async function build(name: string, ops: Op[]): Promise<void> {
  const doc = Document.empty();
  const result = execute(doc, ops);
  if (!result.ok) throw new Error(`${name}: op[${result.error!.index}] ${result.error!.op}: ${result.error!.message}${result.error!.hint ? ` (${result.error!.hint})` : ""}`);
  for (const w of result.warnings) console.warn(`  warning ${name} op[${w.index}] ${w.op}: ${w.message}`);
  const findings = lintDocument(doc);
  const errors = findings.filter((f) => f.severity === "error");
  const file = resolve(outDir, `${name}.docx`);
  mkdirSync(outDir, { recursive: true });
  writeFileSync(file, await doc.save());
  console.log(`${file}: lint: ${errors.length} error(s), ${findings.length - errors.length} other finding(s)`);
  for (const f of findings) console.log(`  [${f.severity}] ${f.rule}${f.target ? ` ${f.target}` : ""}: ${f.message}`);
}

const heat2024 = [412, 388, 331, 214, 121, 64, 49, 52, 108, 236, 342, 401];
const heat2025 = [371, 340, 287, 176, 97, 55, 46, 47, 88, 189, 281, 334];
const cover = await photo("commons", "135358985");

// ── 1. Report (German): contents, numbered headings, footnotes, table, figure, cross-reference ──

const report: Op[] = [
  {
    op: "doc.create",
    theme: "editorial",
    lang: "de-DE",
    title: "Nahwärme im Quartier Lindenhof",
    author: "Stadtwerke Altmühl",
    seed: 3,
    template: "report",
    content: {
      title: "Nahwärme im Quartier Lindenhof",
      subtitle: "Zwischenbericht nach der ersten Heizperiode",
      author: "Jana Brettschneider",
      organization: "Stadtwerke Altmühl, Abteilung Wärme",
      date: "14. November 2026",
      shortTitle: "Nahwärme Lindenhof, Zwischenbericht 2026",
      // Contents with the chapter headings: Word fills in the page numbers when it updates the field
      // (the field is marked dirty); LibreOffice and the preview show the entries without them.
      toc: true,
      headingNumbers: false,
      cover: {
        src: cover.src,
        alt: `Flache Halle eines Fernheizwerks mit Wärmespeicher und Schornstein hinter einem abgeernteten Feld, bewölkter Himmel. Foto: ${cover.credit}`,
        credit: `Titelbild: Fernheizwerk Øster Toreby (Dänemark). Foto: ${cover.credit}`,
        focusY: 0.55,
      },
      summary: [
        "Das Nahwärmenetz hat seine erste Heizperiode bestanden: Die 214 Wohnungen verbrauchten 13 Prozent weniger Wärme als im Jahr davor, die Kilowattstunde kostete aber 0,8 Cent mehr als geplant.",
        "Seit Oktober 2025 versorgt eine Heizzentrale mit zwei Wärmepumpen und einem Holzhackschnitzelkessel das Quartier Lindenhof. Dieser Bericht fasst Verbrauch, Kosten, Störungen und die Rückmeldungen der Bewohnerinnen und Bewohner zusammen.",
        "Die Anlage fiel an vier Tagen teilweise aus, am längsten sechs Stunden. Für die zweite Heizperiode empfehlen wir drei Änderungen, die im letzten Kapitel beschrieben sind.",
      ],
      sections: [
        {
          heading: "Ausgangslage",
          body: [
            "Die 14 Häuser des Quartiers stammen aus den Jahren 1958 bis 1964 und wurden bis 2025 über Gasetagenheizungen und sechs Ölkessel beheizt. Der Stadtrat beschloss im März 2024, das Quartier an ein Nahwärmenetz anzuschließen.[^Beschluss des Stadtrats vom 12. März 2024, Vorlage 2024/031.]",
            "Die Heizzentrale steht auf dem früheren Garagenhof an der Lindenstraße. Das Netz ist 1,9 Kilometer lang; die Vorlauftemperatur beträgt im Winter 68\u00A0°C und im Sommer 58\u00A0°C.",
          ],
        },
        {
          heading: "Ergebnisse der ersten Heizperiode",
          id: "ergebnisse",
          body: ["Die Heizperiode dauerte vom 1. Oktober 2025 bis zum 30. April 2026. Alle Werte sind witterungsbereinigt.[^Bereinigung mit den Gradtagszahlen der Station Weißenburg des Deutschen Wetterdienstes.]",
            {
              type: "chart",
              id: "verlauf",
              kind: "line",
              categories: ["Jan", "Feb", "Mär", "Apr", "Mai", "Jun", "Jul", "Aug", "Sep", "Okt", "Nov", "Dez"],
              series: [
                { name: "2024", values: heat2024 },
                { name: "2025", values: heat2025 },
              ],
              highlight: "2025",
              numberFormat: "#,##0",
              height: 150,
              alt: "Liniendiagramm: Der Wärmeverbrauch 2025 liegt in jedem Monat unter dem von 2024; der Abstand ist im Winter am größten.",
              caption: "Im Winter verbrauchte das Quartier 2025 deutlich weniger Wärme als 2024, im Sommer gleich viel. Monatswerte in Megawattstunden; Quelle: Zählerdaten der Stadtwerke.",
            },
          ],
        },
        {
          heading: "Verbrauch",
          level: 2,
          body: [
            "Die Häuser verbrauchten zusammen 2.311 Megawattstunden Wärme, 346 weniger als im Jahr davor. Den größten Anteil am Rückgang hat der hydraulische Abgleich, der beim Anschluss jedes Hauses vorgenommen wurde.",
            {
              type: "table",
              id: "verbrauch",
              caption: "Wärmeverbrauch nach Hausgruppen in Megawattstunden",
              rows: [
                ["Hausgruppe", "Wohnungen", "2024/25", "2025/26", "Änderung"],
                ["Lindenstraße 2–12", "84", "1.012", "861", "−15 %"],
                ["Am Anger 1–9", "70", "894", "792", "−11 %"],
                ["Schulweg 3–11", "60", "751", "658", "−12 %"],
                ["Quartier gesamt", "214", "2.657", "2.311", "−13 %"],
              ],
              total: true,
              source: "Quelle: Wärmemengenzähler der Hausübergabestationen, witterungsbereinigt.",
            },
          ],
        },
        {
          heading: "Kosten",
          level: 2,
          body: [
            "Der Arbeitspreis betrug im Mittel 11,6 Cent je Kilowattstunde. Kalkuliert waren 10,8 Cent. Zwei Ursachen erklären die Abweichung:",
            { type: "list", kind: "number", items: ["Der Strompreis für die Wärmepumpen lag im Januar und Februar 2026 um 19 Prozent über dem Planwert.", "Der Hackschnitzelkessel lief wegen einer defekten Förderschnecke 23 Tage nicht; in dieser Zeit übernahm der Gas-Spitzenkessel."] },
            "Für einen Haushalt mit 70 Quadratmetern ergibt das Mehrkosten von rund 55 Euro im Jahr.",
          ],
        },
        {
          heading: "Störungen",
          level: 2,
          body: [
            "An vier Tagen war die Versorgung eingeschränkt. Die längste Unterbrechung dauerte sechs Stunden (17. Januar 2026, Ausfall der Netzpumpe 2). Seit dem Einbau einer zweiten Pumpe im Februar gab es keinen Ausfall mehr.",
            { type: "list", items: ["17. Januar: Netzpumpe 2 ausgefallen, sechs Stunden ohne Wärme in 60 Wohnungen", "3. Februar: Förderschnecke blockiert, kein Ausfall für die Haushalte", "21. Februar und 2. März: Regelung der Übergabestation Schulweg 7, jeweils zwei Stunden"] },
          ],
        },
        {
          heading: "Rückmeldungen aus dem Quartier",
          body: [
            "Im Mai 2026 haben wir alle Haushalte schriftlich befragt; 131 von 214 haben geantwortet. 78 Prozent sind mit der Wärmeversorgung zufrieden oder sehr zufrieden. Am häufigsten kritisiert wurde die Information während der Störung im Januar.",
            { type: "paragraph", style: "Quote", text: "Die Heizung war nach ein paar Stunden wieder warm. Geärgert hat mich, dass niemand ans Telefon ging." },
            "Die Stadtwerke haben daraufhin eine Störungsnummer eingerichtet, die rund um die Uhr besetzt ist.",
          ],
        },
        {
          heading: "Empfehlungen für die zweite Heizperiode",
          body: [
            "Aus den Ergebnissen der ersten Heizperiode (ab Seite ) leiten wir drei Maßnahmen ab:",
            {
              type: "list",
              kind: "number",
              items: [
                "Für 60 Prozent des Strombedarfs der Wärmepumpen einen Festpreis bis April 2027 vereinbaren.",
                "Die Vorlauftemperatur im Schulweg testweise auf 64\u00A0°C senken; die Heizkörper dort sind groß genug.",
                "Die Jahresabrechnung um eine Seite mit dem Vergleich zum Vorjahr ergänzen.",
              ],
            },
            "Über die Umsetzung berichten wir im Mai 2027.",
          ],
        },
      ],
    },
  },
  { op: "crossRef.add", heading: "Empfehlungen für die zweite Heizperiode", paragraph: 1, to: "kt:ergebnisse", show: "page", afterText: "(ab Seite " },
  { op: "footnote.add", heading: "Kosten", paragraph: 1, afterText: "11,6 Cent je Kilowattstunde", text: "Brutto, ohne Grundpreis. Der Grundpreis beträgt 9,40 Euro je Wohnung und Monat." },
];

// ── 2. Letter (German, DIN 5008) ─────────────────────────────────────────────

const sender = {
  name: "Tischlerei Brandt & Söhne",
  lines: ["Mühlgasse 4 · 91781 Weißenburg", "Telefon 09141 55 02 18 · werkstatt@brandt-soehne.example"],
  returnAddress: "Tischlerei Brandt & Söhne · Mühlgasse 4 · 91781 Weißenburg",
  contact: "Brandt & Söhne GmbH · Amtsgericht Ansbach HRB\u00A04417 · USt-IdNr. DE\u00A0132\u00A0558\u00A0904 · IBAN DE12\u00A07645\u00A00000\u00A00002\u00A02318\u00A077",
};

const letter: Op[] = [
  {
    op: "doc.create",
    theme: "swiss",
    lang: "de-DE",
    title: "Terminbestätigung Aufmaß",
    author: "Tischlerei Brandt & Söhne",
    seed: 5,
    template: "letter",
    content: {
      sender,
      recipient: ["Frau", "Dr. Miriam Castellani", "Am Hofgarten 17", "91710 Gunzenhausen"],
      info: { "Ihr Auftrag vom": "12. November 2026", "Ansprechpartnerin": "Henrike Brandt", "Telefon": "09141 55 02 18", "E-Mail": "hb@brandt-soehne.example" },
      date: "20. November 2026",
      subject: "Aufmaß für Ihre Einbauschränke am 3. Dezember",
      salutation: "Sehr geehrte Frau Dr. Castellani,",
      body: [
        "vielen Dank für Ihren Auftrag vom 12. November. Für das Aufmaß der beiden Einbauschränke im Dachgeschoss kommt unser Meister Jonas Brandt am Donnerstag, 3. Dezember, um 8:30 Uhr zu Ihnen. Er braucht etwa eine Stunde.",
        "Bitte räumen Sie die beiden Nischen bis dahin frei, damit wir Wände und Dachschräge vollständig messen können. Falls Sie schon wissen, welche Griffe und welche Innenaufteilung Sie möchten, bringen wir Muster mit. Ein kurzer Anruf genügt.",
        "Die Fertigung dauert nach dem Aufmaß vier Wochen. Den Einbau planen wir für die zweite Januarwoche; den genauen Tag stimmen wir am 3. Dezember mit Ihnen ab.",
      ],
      signature: { name: "Henrike Brandt", role: "Geschäftsführerin" },
      enclosures: ["Auftragsbestätigung Nr. 2026-118"],
    },
  },
];

// ── 3. Offer (German) ────────────────────────────────────────────────────────

const offer: Op[] = [
  {
    op: "doc.create",
    theme: "swiss",
    lang: "de-DE",
    title: "Angebot 2026-131",
    author: "Tischlerei Brandt & Söhne",
    seed: 5,
    template: "offer",
    content: {
      sender,
      recipient: ["Kanzlei Oberhuber & Partner", "Herrn Stefan Oberhuber", "Marktplatz 9", "91781 Weißenburg"],
      number: "2026-131",
      customerNumber: "10482",
      date: "20. November 2026",
      validUntil: "31. Januar 2027",
      subject: "Angebot 2026-131: Empfangstresen und Aktenschränke",
      salutation: "Sehr geehrter Herr Oberhuber,",
      intro: ["nach unserem Termin am 16. November bieten wir Ihnen den Empfangstresen und die Aktenschränke an, gefertigt in Eiche, geölt, nach den Zeichnungen vom 18. November."],
      items: [
        { description: "Empfangstresen", details: "Eiche massiv, 2,40 × 0,75 m, abschließbares Fach", quantity: 1, unit: "Stk.", unitPrice: 4860 },
        { description: "Aktenschrank, zweitürig", details: "Eiche furniert, 1,00 × 2,20 × 0,42 m", quantity: 3, unit: "Stk.", unitPrice: 1490 },
        { description: "Lieferung und Montage", details: "zwei Monteure, einschließlich Anfahrt", quantity: 14, unit: "Std.", unitPrice: 68 },
        { description: "Entsorgung der alten Möbel", quantity: 1, unit: "pauschal", unitPrice: 240 },
      ],
      terms: ["Lieferzeit: sechs Wochen nach Auftragseingang", "Zahlung: 30 % bei Auftrag, 70 % nach Montage, jeweils 14 Tage netto"],
      outro: ["Bei Auftrag bis zum 11. Dezember montieren wir in der letzten Januarwoche."],
      signature: { name: "Henrike Brandt", role: "Geschäftsführerin" },
    },
  },
];

// ── 4. Invoice (German) ──────────────────────────────────────────────────────

const invoice: Op[] = [
  {
    op: "doc.create",
    theme: "swiss",
    lang: "de-DE",
    title: "Rechnung 2026-0412",
    author: "Tischlerei Brandt & Söhne",
    seed: 5,
    template: "invoice",
    content: {
      sender,
      recipient: ["Frau", "Dr. Miriam Castellani", "Am Hofgarten 17", "91710 Gunzenhausen"],
      number: "2026-0412",
      customerNumber: "10377",
      date: "20. November 2026",
      serviceDate: "9.–13. November 2026",
      intro: ["für die Reparatur und das Aufarbeiten Ihrer Haustür berechnen wir:"],
      items: [
        { description: "Haustür ausbauen, abbeizen und neu ölen", quantity: 11.5, unit: "Std.", unitPrice: 64 },
        { description: "Schwelle in Eiche erneuern", details: "einschließlich Material", quantity: 1, unit: "Stk.", unitPrice: 185 },
        { description: "Dichtungen und Schließblech", quantity: 1, unit: "Satz", unitPrice: 72.4 },
      ],
      payment: ["Bitte überweisen Sie den Gesamtbetrag bis zum **4. Dezember 2026** auf das Konto IBAN DE12\u00A07645\u00A00000\u00A00002\u00A02318\u00A077 (Sparkasse Mittelfranken-Süd) und geben Sie als Verwendungszweck die Rechnungsnummer 2026-0412 an.", "Vielen Dank für Ihren Auftrag."],
    },
  },
];

// ── 5. Memo (English) ────────────────────────────────────────────────────────

const memo: Op[] = [
  {
    op: "doc.create",
    theme: "terra",
    lang: "en-GB",
    title: "Office move: decisions needed",
    author: "Priya Raman",
    seed: 2,
    template: "memo",
    content: {
      to: "Department heads",
      from: "Priya Raman, Facilities",
      cc: "Works council",
      date: "20 November 2026",
      subject: "The move to Canal Street needs three decisions by 4 December",
      body: [
        "The lease for Canal Street is signed and the fit-out starts on 11 January. To order furniture and book the movers on time I need three decisions from each department by **Friday, 4 December**.",
        { type: "list", kind: "number", items: ["How many desks you need on a normal Tuesday, not on paper headcount.", "Whether your team wants one shared project room or two small call rooms.", "Who will be your move contact for the week of 15 February."] },
        "Floor plans are on the shared drive under *Facilities / Canal Street*. The fourth floor has less daylight on the north side; teams that take it get the larger kitchen.",
        { type: "table", caption: "Move dates by floor", rows: [["Floor", "Departments", "Packing day", "First day at Canal Street"], ["2", "Finance, Legal", "12 February", "16 February"], ["3", "Sales, Support", "17 February", "19 February"], ["4", "Engineering", "19 February", "23 February"]] },
        "If a date does not work for your team, tell me this week. After 4 December the schedule is fixed with the movers.",
      ],
    },
  },
];

// ── 6. Meeting notes (German) ────────────────────────────────────────────────

const meeting: Op[] = [
  {
    op: "doc.create",
    theme: "editorial",
    lang: "de-DE",
    title: "Baubesprechung Kita Sonnenweg",
    author: "Architekturbüro Vogt",
    seed: 4,
    template: "meeting-notes",
    content: {
      title: "Baubesprechung Kita Sonnenweg",
      date: "18. November 2026, 9:00–10:20 Uhr",
      location: "Baucontainer, Sonnenweg 6",
      attendees: ["Carla Vogt (Architektur)", "Mehmet Aydın (Bauleitung)", "Ruth Hansen (Stadt, Hochbauamt)", "Felix Krämer (Elektro Krämer)"],
      absent: ["Tobias Lenz (Statik)"],
      recorder: "Carla Vogt",
      topics: [
        { title: "Stand Rohbau", notes: ["Die Decke über dem Erdgeschoss ist betoniert und seit 12. November ausgeschalt. Der Dachstuhl wird ab 24. November gestellt; das Holz ist geliefert."], decisions: ["Richtfest am 4. Dezember um 14 Uhr."] },
        { title: "Fenster", notes: ["Der Fensterbauer meldet zwei Wochen Verzug bei den Elementen der Südfassade. Ohne Fenster kann der Estrich nicht vor Weihnachten eingebracht werden.", "Herr Aydın schlägt vor, die Südfassade mit Folie zu schließen und den Estrich wie geplant einzubringen."], decisions: ["Die Öffnungen der Südfassade werden bis 27. November provisorisch geschlossen.", "Die Mehrkosten trägt der Fensterbauer; Frau Hansen schreibt ihn an."] },
        { title: "Elektro", notes: ["Die Leerrohre im Erdgeschoss sind verlegt. Für den Mehrzweckraum fehlt noch der Plan der Deckenauslässe."] },
      ],
      actions: [
        { task: "Fensterbauer wegen Verzug und Kosten anschreiben", owner: "R. Hansen", due: "20.11." },
        { task: "Einladung Richtfest verschicken", owner: "R. Hansen", due: "24.11." },
        { task: "Plan Deckenauslässe Mehrzweckraum an Elektro Krämer", owner: "C. Vogt", due: "25.11." },
        { task: "Südfassade provisorisch schließen", owner: "M. Aydın", due: "27.11." },
      ],
      next: "2. Dezember 2026, 9:00 Uhr, Baucontainer",
    },
  },
];

// ── 7. CV (English) ──────────────────────────────────────────────────────────

const cv: Op[] = [
  {
    op: "doc.create",
    theme: "editorial",
    lang: "en-GB",
    paper: "a4",
    title: "CV Naledi Okafor",
    author: "Naledi Okafor",
    seed: 6,
    template: "cv",
    content: {
      name: "Naledi Okafor",
      headline: "Hydrologist, flood forecasting",
      contact: ["naledi.okafor@example.org", "+44 20 7946 0155", "Bristol, UK"],
      profile: "Hydrologist with nine years in operational flood forecasting. I build and run the models behind river warnings, and I explain their limits to the people who have to act on them.",
      experience: [
        { title: "Senior Hydrologist", organization: "Severn Basin Authority", place: "Bristol", period: "2021 – present", points: ["Lead a team of five that issues flood warnings for 41 gauging stations.", "Cut the median lead-time error for the lower Severn from 3.1 to 1.9 hours by replacing the routing model.", "Wrote the duty handbook now used by all three regional forecasting rooms."] },
        { title: "Hydrologist", organization: "Arup", place: "Cardiff", period: "2017 – 2021", points: ["Flood risk assessments for 60 sites in Wales and the West Midlands.", "Built the rainfall-runoff model for the Taff barrage study."] },
      ],
      more: [
        {
          heading: "Selected publications",
          lines: [
            "Okafor, N. and Hughes, R. (2024). Lead time against false alarms: three winters of probabilistic warnings on the Severn. Journal of Flood Risk Management 17(2).",
            "Okafor, N. (2019). Rainfall-runoff calibration with sparse gauges: the Taff catchment. Hydrology Research 50(4).",
          ],
        },
        { heading: "Memberships", lines: ["British Hydrological Society, committee member since 2022", "Chartered Institution of Water and Environmental Management (CIWEM)"] },
      ],
      education: [
        { title: "MSc Hydrology and Water Resources", organization: "Imperial College London", period: "2016 – 2017", text: "Thesis: snowmelt contribution to winter floods in the upper Wye." },
        { title: "BSc Physical Geography", organization: "University of Cape Town", period: "2012 – 2015" },
      ],
      skills: [{ label: "Modelling", items: ["HEC-HMS", "MIKE 11", "LISFLOOD"] }, { label: "Programming", items: ["Python", "R", "PostGIS"] }, { label: "Languages", items: ["English", "isiZulu", "German (B2)"] }],
    },
  },
];

// ── 8. Draft in review (German): comments and tracked changes ────────────────

const reviewer = { author: "Ruth Hansen", date: "2026-11-19T15:40:00Z" };

const review: Op[] = [
  { op: "doc.create", theme: "editorial", lang: "de-DE", title: "Nutzungsordnung Werkstatt (Entwurf)", author: "Carla Vogt", seed: 1 },
  { op: "section.update", header: { right: "Entwurf vom 17. November 2026" }, footer: { center: "{page}" } },
  { op: "paragraph.add", id: "title", style: "Title", text: "Nutzungsordnung der Werkstatt" },
  { op: "heading.add", level: 2, text: "Öffnungszeiten" },
  { op: "paragraph.add", id: "zeiten", text: "Die Werkstatt ist dienstags und donnerstags von 16 bis 21 Uhr geöffnet. Während der Schulferien bleibt sie geschlossen." },
  { op: "heading.add", level: 2, text: "Maschinen" },
  { op: "paragraph.add", id: "maschinen", text: "Kreissäge, Hobelmaschine und Fräse dürfen nur nach einer Einweisung benutzt werden. Die Einweisung gilt zwei Jahre." },
  { op: "list.add", id: "regeln", items: ["Schutzbrille und Gehörschutz tragen", "Maschinen nach Gebrauch absaugen", "Schäden sofort im Werkstattbuch eintragen"] },
  { op: "heading.add", level: 2, text: "Material und Kosten" },
  { op: "paragraph.add", id: "kosten", text: "Die Nutzung kostet 4 Euro je Stunde. Holz und Verbrauchsmaterial werden nach Aushang berechnet." },
  // The review: what a second person changed and asked.
  { op: "revision.replace", id: "zeiten", find: "16 bis 21 Uhr", with: "15 bis 20 Uhr", ...reviewer },
  { op: "comment.add", id: "zeiten", text: "Während der Schulferien bleibt sie geschlossen.", comment: "Auch in den Herbstferien? Der Kurs von Herrn Aydın läuft dann weiter.", ...reviewer },
  { op: "revision.insert", id: "maschinen", text: " und der Bandschleifer", afterText: "Fräse", ...reviewer },
  { op: "revision.delete", id: "maschinen", text: " Die Einweisung gilt zwei Jahre.", ...reviewer },
  { op: "comment.add", id: "kosten", text: "4 Euro", comment: "Der Vorstand hat am 3. November 5 Euro beschlossen.", ...reviewer },
  { op: "revision.insert", text: "Kinder unter 14 Jahren arbeiten nur in Begleitung einer erwachsenen Person.", newParagraph: { after: "kt:regeln" }, ...reviewer },
];

await build("docx-bericht-nahwaerme", report);
await build("docx-brief", letter);
await build("docx-angebot", offer);
await build("docx-rechnung", invoice);
await build("docx-memo", memo);
await build("docx-protokoll", meeting);
await build("docx-lebenslauf", cv);
await build("docx-entwurf-review", review);
