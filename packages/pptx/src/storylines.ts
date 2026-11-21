import { KontorError } from "@kontor/core";
import type { EVIDENCE } from "./ops.js";

type Evidence = (typeof EVIDENCE)[number];

export interface StorylineSlide {
  role: string;
  question: string;
  evidence: Evidence;
  optional?: boolean;
}
export interface StorylineSection {
  role: string;
  question: string;
  slides: StorylineSlide[];
}
export interface Storyline {
  name: string;
  label: string;
  description: string;
  when: string;
  mode: "present" | "read";
  tone: "bold" | "calm" | "formal" | "playful" | "cinematic";
  purpose: "talk" | "handout" | "pitch" | "lesson" | "report";
  /** The question the one-sentence deck message answers. */
  messageQuestion: string;
  sections: StorylineSection[];
}

const s = (role: string, question: string, evidence: Evidence, optional?: boolean): StorylineSlide =>
  optional ? { role, question, evidence, optional } : { role, question, evidence };
const c = (role: string, question: string, ...slides: StorylineSlide[]): StorylineSection => ({ role, question, slides });

export const STORYLINES: readonly Storyline[] = [
  {
    name: "pitch",
    label: "Pitch",
    description: "Investor or sales pitch: problem, proof it is real, solution, how it works, traction, ask.",
    when: "You must win a decision or funding in a live talk and need momentum from pain to ask.",
    mode: "present",
    tone: "bold",
    purpose: "pitch",
    messageQuestion: "What do we offer, to whom, and what do we ask for, in one sentence?",
    sections: [
      c("problem", "What painful problem do our customers have today?",
        s("pain", "Who suffers from what, and how badly?", "text"),
        s("proof-of-pain", "What number shows the problem is real and large?", "chart"),
        s("voice", "What does a customer say about this pain in their own words?", "quote", true)),
      c("solution", "What do we do about it?",
        s("answer", "What is our solution, in one sentence a customer would repeat?", "image"),
        s("mechanism", "How does it work, step by step?", "diagram"),
        s("difference", "Why is this better than the alternatives people use now?", "table")),
      c("proof", "Why should anyone believe it works?",
        s("traction", "What measurable progress have we made so far?", "chart"),
        s("customer", "What does a real customer say about the result?", "quote"),
        s("market", "How big is the opportunity we can reach?", "chart", true)),
      c("ask", "What do we want from the audience now?",
        s("ask", "What exactly are we asking for, and what will it achieve?", "text"),
        s("use", "What will the money or support be spent on, and by when?", "table")),
    ],
  },
  {
    name: "decision",
    label: "Decision memo",
    description: "Recommendation first (Minto/SCQA): situation, complication, options compared, risks, next steps.",
    when: "A reader must decide something and may read the deck alone, without you presenting.",
    mode: "read",
    tone: "formal",
    purpose: "report",
    messageQuestion: "What do we recommend that the reader decides?",
    sections: [
      c("recommendation", "What should be decided, and why is it the right call?",
        s("recommendation", "What do we recommend, in one sentence with the main reason?", "text"),
        s("impact", "What do we gain if the reader agrees?", "chart")),
      c("situation", "What is the situation everyone agrees on?",
        s("situation", "What is the current state, in facts the reader accepts?", "table"),
        s("trend", "How has it developed so far?", "chart", true)),
      c("complication", "What changed or went wrong so that we must act?",
        s("complication", "What is the problem that forces a decision now?", "text"),
        s("cost-of-waiting", "What does it cost to do nothing?", "chart")),
      c("options", "Which options exist, and how do they compare?",
        s("options", "How do the options compare on the criteria that matter?", "table"),
        s("best-option", "Why does the recommended option beat the others?", "diagram")),
      c("risks-next", "What can go wrong, and what happens next?",
        s("risks", "Which risks matter most, and how do we contain them?", "table"),
        s("next-steps", "Who does what by when once the decision is made?", "diagram")),
    ],
  },
  {
    name: "status-report",
    label: "Status report",
    description: "Where we stand against plan, what moved, what is at risk, which decisions are needed.",
    when: "Regular project or team update for stakeholders who want the state in two minutes.",
    mode: "read",
    tone: "calm",
    purpose: "report",
    messageQuestion: "Are we on track, and what do we need from the reader?",
    sections: [
      c("standing", "Where do we stand against the plan?",
        s("overall", "Are we on track, ahead or behind, and by how much?", "chart"),
        s("milestones", "Which milestones are done, due next, or late?", "table")),
      c("progress", "What moved since the last report?",
        s("done", "What did we finish, and what does it enable?", "text"),
        s("numbers", "Which key figure changed, and by how much?", "chart", true)),
      c("risks", "What is at risk?",
        s("top-risk", "Which risk could hurt the plan most, and why?", "text"),
        s("mitigation", "What are we doing about each open risk?", "table")),
      c("decisions", "What do we need from the reader?",
        s("decision", "Which decision or help do we need, and by when?", "text"),
        s("outlook", "What will the next report show if we get it?", "diagram", true)),
    ],
  },
  {
    name: "lesson",
    label: "Lesson",
    description: "Talk or class: hook question, one concept per chapter with an example, check, takeaway.",
    when: "You teach or explain a topic to an audience that should remember and be able to apply it.",
    mode: "present",
    tone: "calm",
    purpose: "lesson",
    messageQuestion: "What should the audience be able to say or do after this lesson?",
    sections: [
      c("hook", "Why should the audience care about this topic?",
        s("question", "Which surprising question makes the audience want the answer?", "image"),
        s("promise", "What will they understand or be able to do by the end?", "text")),
      c("concept-one", "What is the first idea they need?",
        s("idea", "What is the first concept, explained in one plain sentence?", "diagram"),
        s("example", "Which concrete example shows this concept at work?", "image")),
      c("concept-two", "What is the second idea, building on the first?",
        s("idea", "What is the second concept and how does it follow from the first?", "diagram"),
        s("example", "Which concrete example or data set shows it at work?", "chart"),
        s("misconception", "What do people often get wrong about it?", "quote", true)),
      c("check", "Did the audience understand?",
        s("check", "Which question lets the audience test their understanding?", "text"),
        s("answer", "What is the answer, and why is it so?", "table")),
      c("takeaway", "What should stay in their heads?",
        s("takeaway", "What is the one thing to remember, as a sentence?", "quote")),
    ],
  },
  {
    name: "research-findings",
    label: "Research findings",
    description: "Question, method, findings each with data, limits, implication.",
    when: "You report a study, analysis or investigation to readers who will check the evidence.",
    mode: "read",
    tone: "formal",
    purpose: "report",
    messageQuestion: "What did we find out, in one sentence?",
    sections: [
      c("question", "What did we want to find out, and why?",
        s("question", "Which question does this work answer, and why does it matter?", "text"),
        s("background", "What was known before, and what was missing?", "table", true)),
      c("method", "How did we find out?",
        s("design", "How did we study it, in a way the reader can judge?", "diagram"),
        s("data", "What data did we use, and how much of it?", "table")),
      c("findings", "What did we find?",
        s("finding-one", "What is the first finding, stated as a claim with its number?", "chart"),
        s("finding-two", "What is the second finding, stated as a claim with its number?", "chart"),
        s("finding-three", "What is the third finding, stated as a claim with its evidence?", "table"),
        s("surprise", "Which result contradicted our expectation?", "quote", true)),
      c("limits", "How far can the findings be trusted?",
        s("limits", "Which limits or biases could change the result?", "text"),
        s("robustness", "What checks did we run to test the result?", "table", true)),
      c("implication", "What follows from this?",
        s("implication", "What should the reader do or research next because of this?", "text"),
        s("open", "Which question remains open?", "diagram")),
    ],
  },
  {
    name: "product-launch",
    label: "Product launch",
    description: "The change in one sentence, before/after, demo steps, availability and pricing, call to action.",
    when: "You announce a product or feature and want people to try or buy it.",
    mode: "present",
    tone: "bold",
    purpose: "talk",
    messageQuestion: "What is new, and why should the audience care, in one sentence?",
    sections: [
      c("change", "What is new?",
        s("headline", "What changes for the user, in one sentence?", "image"),
        s("before-after", "How did the task look before, and how does it look now?", "table")),
      c("demo", "How does it work in practice?",
        s("step-one", "What is the first thing the user does, and what happens?", "image"),
        s("step-two", "What is the next step, and what does the user get?", "image"),
        s("step-three", "What is the final result the user sees?", "diagram"),
        s("proof", "Which number shows the improvement?", "chart", true)),
      c("availability", "When and for how much can people get it?",
        s("availability", "Who can use it, starting when?", "text"),
        s("pricing", "What does it cost, and what is included?", "table")),
      c("action", "What should the audience do next?",
        s("cta", "What is the one action we want people to take today?", "text"),
        s("voice", "What does an early user say about it?", "quote", true)),
    ],
  },
  {
    name: "project-review",
    label: "Project review",
    description: "Goal versus result, what worked, what did not, the cause, what we change.",
    when: "A project or quarter is over and the team wants to learn from it.",
    mode: "present",
    tone: "calm",
    purpose: "talk",
    messageQuestion: "What did we learn that changes how we work?",
    sections: [
      c("result", "Did we reach the goal?",
        s("goal", "What did we set out to achieve?", "text"),
        s("result", "What did we actually achieve, measured against the goal?", "chart")),
      c("worked", "What worked well?",
        s("success", "Which decision or habit produced the best result?", "text"),
        s("evidence", "What shows that it worked?", "chart", true)),
      c("did-not", "What did not work?",
        s("failure", "Where did we miss the plan, and by how much?", "table"),
        s("impact", "What did that cost us?", "image", true)),
      c("cause", "Why did it happen?",
        s("root-cause", "What was the real cause behind the miss, not just the symptom?", "diagram"),
        s("voice", "What did someone on the team say that explains it?", "quote", true)),
      c("change", "What do we change?",
        s("change", "Which changes do we make next time, and who owns each?", "table"),
        s("commitment", "What is the first change we start this week?", "text")),
    ],
  },
  {
    name: "story",
    label: "Story",
    description: "Keynote or documentary arc: scene, turning point, consequences, meaning for the audience.",
    when: "You want the audience to feel and remember a story, not to study a table.",
    mode: "present",
    tone: "cinematic",
    purpose: "talk",
    messageQuestion: "What does this story mean for the audience, in one sentence?",
    sections: [
      c("scene", "Where and when does the story start?",
        s("setting", "What did the world look like before anything changed?", "image"),
        s("person", "Who is at the center, and what do they want?", "image"),
        s("stakes", "What was at stake?", "text")),
      c("turning-point", "What changed everything?",
        s("event", "What happened that could not be undone?", "image"),
        s("moment", "What was said or felt at that moment?", "quote")),
      c("consequences", "What followed?",
        s("ripple", "How did the change spread, and to whom?", "diagram"),
        s("scale", "How big was the effect in numbers?", "chart"),
        s("aftermath", "What did the world look like afterwards?", "image", true)),
      c("meaning", "What does it mean for the audience?",
        s("lesson", "What does this story teach that applies to us?", "text"),
        s("invitation", "What can the audience do differently tomorrow?", "quote")),
    ],
  },
];

export function listStorylines(): Storyline[] {
  return [...STORYLINES];
}

export function getStoryline(name: string): Storyline | undefined {
  return STORYLINES.find((x) => x.name === name);
}

const countSlides = (x: Storyline): number => x.sections.reduce((n, sec) => n + sec.slides.length, 0);

export function describeStorylines(): {
  name: string;
  label: string;
  description: string;
  when: string;
  mode: string;
  slides: number;
  messageQuestion: string;
  sections: { role: string; question: string; slides: { role: string; question: string; evidence: string; optional?: boolean }[] }[];
}[] {
  return STORYLINES.map((x) => ({
    name: x.name,
    label: x.label,
    description: x.description,
    when: x.when,
    mode: x.mode,
    slides: countSlides(x),
    messageQuestion: x.messageQuestion,
    sections: x.sections.map((sec) => ({ role: sec.role, question: sec.question, slides: sec.slides.map((sl) => ({ ...sl })) })),
  }));
}

/** Turns answers into the argument of deck.outline. answers.sections[i].slides[j] is the claim for that slide; optional slides without an answer are left out; a missing required answer throws KontorError("storyline_incomplete") naming section role and slide role. */
export function storylineOutline(
  name: string,
  answers: { message: string; title?: string; meta?: string; sections: { claim: string; title?: string; slides: (string | undefined)[] }[] },
): Record<string, unknown> {
  const sl = getStoryline(name);
  if (!sl) throw new KontorError("unknown_storyline", `unknown storyline "${name}"`, `Choose ${STORYLINES.map((x) => x.name).join(", ")}.`);
  if (answers.sections.length > sl.sections.length) throw new KontorError("storyline_too_many", `storyline "${name}" has ${sl.sections.length} sections, got ${answers.sections.length}`, "Give one answer per section of the template, in its order.");
  const sections = sl.sections.map((sec, i) => {
    const a = answers.sections[i];
    if (a && a.slides.length > sec.slides.length) throw new KontorError("storyline_too_many", `storyline "${name}": section "${sec.role}" has ${sec.slides.length} slides, got ${a.slides.length} answers`, "Give one answer per slide of the template, in its order.");
    if (!a?.claim?.trim()) throw new KontorError("storyline_incomplete", `storyline "${name}": section "${sec.role}" has no claim`, `Answer: ${sec.question}`);
    const slides = sec.slides.flatMap((slide, j) => {
      const claim = a.slides[j]?.trim();
      if (claim) return [{ claim, evidence: slide.evidence }];
      if (slide.optional) return [];
      throw new KontorError("storyline_incomplete", `storyline "${name}": section "${sec.role}", slide "${slide.role}" has no answer`, `Answer: ${slide.question}`);
    });
    return { claim: a.claim, ...(a.title ? { title: a.title } : {}), slides };
  });
  return { message: answers.message, ...(answers.title ? { title: answers.title } : {}), ...(answers.meta ? { meta: answers.meta } : {}), sections };
}
