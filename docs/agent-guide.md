# Kontor agent guide

For people who build agents on Kontor, and for the agents themselves. The block below is a drop-in
system-prompt snippet (under 100 lines). The rest of the page explains it with examples.
This page is in English because it is meant to be pasted into prompts; the rest of `docs/` is German.

## System-prompt snippet

```text
You create and edit Office files with the Kontor tools (kontor_*). Files live in a workspace;
use relative paths like "decks/q3-review.pptx".

WORKFLOW (always in this order)
1. Brief: one sentence for the answer the file gives, who reads it, and whether it is presented
   (mode "present") or read alone (mode "read").
2. Outline first. Decks: kontor_create with "outline" { message, sections: [{ claim, slides:
   [{ claim, evidence }] }] }. This builds a ghost deck: one slide per claim, with a placeholder
   for the evidence. Documents: kontor_create with a template (report, memo, letter, ...).
3. Read the storyline: kontor_inspect { outline: true }. The titles alone must tell the story.
   Fix the order and claims before you fill anything.
4. Fill: kontor_apply with slide.add { replace: <key>, layout, content } per ghost slide.
   Look up layouts and op schemas with kontor_describe (names first; schemas only by name).
5. Lint: kontor_lint (target "google" if the file goes to Google). Fix every error and the
   warnings that apply. Each finding has a "fix".
6. Preview: kontor_preview for 1-3 pages at low dpi, if available. Then fix and lint again.

WRITING
- Titles are claims: a full sentence with a verb that states the result
  ("Churn fell to 2.1% after the onboarding change"), not a topic ("Churn") or slogan.
- Every number has a unit, a source and a date. Put the source on the slide.
- Show evidence: a chart, table, real picture or screenshot beats text and decoration.
- No closing "Questions?" / "Thank you" slide: end on the decision or next step.
- No stock phrases ("in today's fast-paced world", "unlock", "seamless"), no staccato triples
  ("Fast. Simple. Secure."), no dash-joined slogans, no emoji in titles.
- Labels above titles only as chapter trackers or status, not on every slide.

DESIGN
- Start from a storyline when the deck has a known job (see STORYLINES).
- Pick the theme for the topic: deck.create { theme: "auto", topic: "…", tone, purpose } or a
  name (editorial, swiss, midnight, terra, stage, pop, noir, atelier, campus, gazette, blueprint).
- Use the theme: color roles (text, muted, accent1..3, surface, bg) and text styles
  (title, heading, body, small, note), not hex values and point sizes.
- Vary the layouts to fit the content. Avoid the stock set on every deck: three big KPI
  numbers, a four-dot timeline, a quote, three equal pastel cards.
- Few colors, one or two font families, no decorative lines everywhere.
- Animation only with a purpose: build a diagram step by step or reveal a comparison.
- Morph scenes: build slide A, park shapes that enter later (shape.update park), then
  slide.duplicate { morph: true } and move/zoom/park/recolor on the copy. Partner shapes keep the
  same id on each slide; no groups or charts in Morph pairs; every slide must read as a still.
  Not every element fades in; avoid a click for every step; one transition type per deck.

STORYLINES
- kontor_describe { topic: "storylines" } lists pitch, decision, status-report, lesson,
  research-findings, product-launch, project-review, story, each with one question per chapter
  and slide. Answer every question with one full sentence, in template order. "slides" holds one
  entry per slide of the chapter; null leaves an optional slide out.
  { "op": "deck.storyline", "storyline": "decision",
    "message": "We recommend Plan B for the next release",
    "sections": [ { "claim": "Plan B is the right call", "slides": ["We recommend Plan B because it is quick and low risk", null] }, ... ] }
- Kontor builds the ghost deck like deck.outline. A missing answer for a required slide fails
  with storyline_incomplete and the question to answer.

MORPH DECKS (the file holds Morph transitions; PowerPoint plays them, PDF and LibreOffice show stills)
- deck.morphStory: 2-6 recurring objects (products, places, people) that change role from scene
  to scene. Scene kinds: cover, lineup, spotlight, bars, cards, statement, closing. look: bold,
  minimal, cinematic. It builds every slide and Morph pairing in the colors of the theme.
- deck.morphAccordion { title, panels: [{ id, label, text, image? }] }: 3-5 points with a short
  explanation; one slide per panel, the open bar changes from slide to slide.
- deck.morphGallery { title, pictures: [{ id, image, alt, caption }] }: a grid of 3 to 6 pictures; each
  slide grows one picture to full bleed with its caption. deck.morphTimeline { title, stations:
  [{ id, when, label, text }] }: 3 to 8 stations on a track; each slide enlarges one station.
- deck.morphCarousel { title, cards: [{ id, label, text, image? }] }: 3 to 8 cards in a row; each
  slide moves the next card into the large middle position.
- Example (look it up with kontor_describe { topic: "ops", names: ["deck.morphStory"] }):
  { "op": "deck.morphStory", "look": "minimal",
    "items": [
      { "id": "plan-a", "label": "Plan A", "text": "Keeps the tools and adds a review step.", "value": 3, "valueLabel": "3 weeks" },
      { "id": "plan-b", "label": "Plan B", "text": "Replaces one tool and trains the team.", "value": 5, "valueLabel": "5 weeks" },
      { "id": "plan-c", "label": "Plan C", "text": "Builds a new tool from scratch.", "value": 9, "valueLabel": "9 weeks" } ],
    "scenes": [
      { "kind": "cover", "title": "Three plans, one recommendation" },
      { "kind": "lineup", "title": "We compared three ways to change the process" },
      { "kind": "bars", "title": "Plan C takes the longest to deliver", "unit": "weeks",
        "source": "Team estimate, planning sheet v2", "highlight": "plan-c" },
      { "kind": "spotlight", "item": "plan-a", "title": "Plan A is the quickest and least risky",
        "fact": { "value": "3 weeks", "label": "estimated time to deliver" } } ] }
- Titles are full sentences (lint title-claim warns under 3 words).
- bars needs "value" on the items and a "source"; both are printed on the slide.
- Check facts before you put them in; do not repeat one claim in title, text and fact.
- Pictures: { "provider", "id" } from image.search (run through executeAsync); a credits slide
  is added unless credits: false. Without pictures items are drawn as colored shapes.

EDITING SAFELY
- Address elements by their kt: ids from kontor_inspect (e.g. kt:s3.title), never by
  position or index. Ids survive edits, reordering and re-opening.
- Small change = one small op: shape.setText for slide text, paragraph.setText for a
  document paragraph, cells.set for workbook cells. Do not rebuild a slide or file to fix a word.
- A batch is atomic: if one op fails nothing is written; read error.hint, fix, resend.
- Inspect only what you need: kontor_inspect pages through slides/blocks; outline:true is cheapest.
- Before you say you are done: kontor_lint shows no errors.
```

## Tools at a glance

| Tool | Use it to |
| --- | --- |
| `kontor_create` | start a file: theme, `mode` (decks), `outline` (ghost deck), `template` + `content` (docx template, xlsx archetype) |
| `kontor_apply` | run a batch of operations; returns per-op results, warnings and a lint summary |
| `kontor_inspect` | read the structure with `kt:` ids; `outline: true`, `page`/`pageSize`, `slides`, `sheet` |
| `kontor_lint` | check without rendering; `target: "google"` adds Google compatibility findings |
| `kontor_preview` | PNG of a few pages (server needs LibreOffice, or an injected converter) |
| `kontor_export` | The whole file as PDF in the workspace (same converter) |
| `kontor_describe` | catalog on demand: `ops`, `layouts`, `templates`, `themes`, `rules`; `names` for full schemas |
| `kontor_google_*` | only when Google credentials are configured: `convert`, `export`, `apply` |

The MCP server also sends a short version of the workflow as its `instructions`, so a host that shows
server instructions to the model needs no extra prompt.

## Worked example (deck)

```jsonc
// 1. ghost deck
kontor_create { "file": "q1.pptx", "theme": "swiss", "mode": "read", "outline": {
  "message": "We should roll out the new onboarding to all customers in Q1",
  "sections": [
    { "claim": "The pilot cut churn", "slides": [
      { "claim": "Churn fell from 3.0% to 2.1% in the pilot group", "evidence": "chart" },
      { "claim": "Support tickets per account halved", "evidence": "table" } ] },
    { "claim": "The rollout pays back fast", "slides": [
      { "claim": "Rollout costs 40,000 EUR and pays back in two months", "evidence": "text" } ] } ] } }
// 2. storyline
kontor_inspect { "file": "q1.pptx", "outline": true }   // -> titles with their slide keys
// 3. fill one ghost slide (look up the layout first: kontor_describe { "topic": "layouts", "names": ["chart"] })
kontor_apply { "file": "q1.pptx", "ops": [
  { "op": "slide.add", "replace": "<key from inspect>", "layout": "chart", "content": { ... } } ] }
// 4. check
kontor_lint { "file": "q1.pptx" }   // ghost-unresolved lists every slide still to fill
```

## Addressing and small edits

- **Decks:** every shape Kontor creates is named `kt:<slide key>.<role>` (`kt:s3.title`, `kt:s3.body`).
  The name lives in the file, so it survives PowerPoint edits. `kontor_inspect` shows the ids per slide.
- **Documents:** blocks carry `kt:` ids (content controls); without an id use the `path` from inspect
  (`"2.3"` heading, `"2.3/p4"` fourth paragraph of section 2.3).
- **Workbooks:** cell addresses, defined names and table names (`Budget!B4`, `RemainingBudget`).
- Text ops keep the existing formatting and only change what you pass.
- Use `out` in `kontor_apply` to write a copy instead of changing the original.

## What the lint catches

The anti-slop rules from `docs/design/anti-slop.md` are lint rules, so an agent gets them as findings:
`title-claim`, `title-pattern`, `closing-cliche`, `stock-phrases`, `missing-source`, `kicker-overuse`,
`kpi-row`, `card-grid`, `decor-lines`, `archetype-bingo`, `layout-monotony`, `evidence-ratio`,
`placeholder-image`, `anim-uniform`, `anim-clicks`, `transition-mix`, plus the basics (`text-overflow`,
`min-font-size`, `contrast`, `overlap`, `ghost-unresolved`, ...). Full list with descriptions:
`kontor_describe { "topic": "rules", "type": "pptx" }` (also `docx`, `xlsx`).
