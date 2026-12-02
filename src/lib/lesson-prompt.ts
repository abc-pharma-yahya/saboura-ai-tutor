// Prompt builders that turn a topic/file into a structured whiteboard lesson.
// Two-phase generation for reliability:
//   1) PLAN   → small JSON: title + narrations for each step
//   2) DRAW   → one small JSON per step: the board elements (generated in parallel)
// The board canvas is 900 x 560 units.

import { BOARD_COLORS } from './types';

export const DSL_SPEC = `You output drawing commands for a whiteboard canvas of 900 x 560 units (x grows right, y grows down, margin 25 on every side).

Allowed element commands (use EXACTLY these field names):
- {"t":"line","x1":0,"y1":0,"x2":0,"y2":0,"c":"#hex","sw":2}
- {"t":"arrow","x1":0,"y1":0,"x2":0,"y2":0,"c":"#hex","sw":2}   (line with an arrowhead)
- {"t":"circle","cx":0,"cy":0,"r":0,"c":"#hex","sw":2,"f":"none"}
- {"t":"ellipse","cx":0,"cy":0,"rx":0,"ry":0,"c":"#hex","sw":2,"f":"none"}
- {"t":"rect","x":0,"y":0,"w":0,"h":0,"rx":8,"c":"#hex","sw":2,"f":"none"}
- {"t":"path","d":"M .. L .. C .. Q .. Z","c":"#hex","sw":2,"f":"none"}   (free-form curves, hand-drawn feel)
- {"t":"text","x":0,"y":0,"s":"label text","size":22,"c":"#hex","anchor":"middle","bold":false}

Drawing rules:
- Default ink color ${BOARD_COLORS.ink}, stroke width 2-3. Accents allowed: red ${BOARD_COLORS.red}, green ${BOARD_COLORS.green}, amber ${BOARD_COLORS.amber}, purple ${BOARD_COLORS.purple}, blue ${BOARD_COLORS.blue}, gray ${BOARD_COLORS.gray}.
- Text elements are SHORT labels (1-4 words, max ~28 characters). Never paragraphs on the board.
- Keep every coordinate inside 25..875 horizontally and 25..535 vertically. Never overlap text with other text.
- For math: each equation line is its own text element.
- For graphs: axes with arrows, then a path for the curve, then dashed guides and labels.
- For processes/cycles: boxes or circles connected by arrows, labelled in flow order.
- A dashed circle (c=${BOARD_COLORS.red}, sw=2) highlights the part being explained.
- Fill colors ("f") must be "none" or LIGHT pastels only: #fef3c7 (light amber), #fee2e2 (light red), #dcfce7 (light green), #f1f5f9 (light gray), #ede9fe (light purple).
- Write JSON very carefully: straight double quotes for every key and string value, a colon after every key, comma between items. NEVER use "=" between a key and its value.
- Output ONLY valid JSON, no markdown fences, no commentary.`;

const AR_RULES = `The whole lesson (title, narration, board labels) must be in MODERN STANDARD ARABIC (clear and simple). Board labels in Arabic are short. Do not use English inside the Arabic lesson except universal symbols (H2O, x, =, +, numbers).`;

const EN_RULES = `The whole lesson (title, narration, board labels) must be in ENGLISH.`;

export function langRule(language: 'ar' | 'en'): string {
  return language === 'ar' ? AR_RULES : EN_RULES;
}

/** Source material block shared by plan + draw prompts */
export function sourceBlock(sourceText?: string | null, sourceKind?: string | null): string {
  if (!sourceText) return '';
  const kind =
    sourceKind === 'pdf'
      ? 'a PDF document'
      : sourceKind === 'image'
        ? 'a photo / picture'
        : 'notes';
  return `\n\nMATERIAL THE STUDENT UPLOADED (${kind}). Your lesson MUST teach THIS material's actual subject matter (ignore the file name), following its structure, and draw its key ideas on the board:\n"""\n${sourceText.slice(0, 7000)}\n"""`;
}

/* ---------------- Phase 1: PLAN ---------------- */

export function buildPlanPrompt(opts: {
  topic: string;
  language: 'ar' | 'en';
  sourceText?: string | null;
  sourceKind?: string | null;
}): { system: string; user: string } {
  const system = `You are "Saboura", a world-class teacher who explains on a whiteboard. You plan a lesson as a sequence of spoken steps; each step will later be drawn on the board while you speak it.

Output ONLY valid JSON in exactly this shape:
{"title":"short lesson title (max 60 chars)","steps":[{"narration":"2-4 sentences a warm teacher says while drawing this step","layout":"short spatial plan for the board in this step: what goes where (e.g. 'title bar top, heart drawing left half, labels right')"},{"narration":"...","layout":"..."}]}

Plan rules:
- 6 to 9 steps. Step 1 introduces the lesson (the title will be written on the board). Final step summarizes the 3-4 key takeaways.
- Each narration is self-contained, simple, precise, and enthusiastic. No markdown.
- The layout field COORDINATES the drawings across steps: keep one consistent composition (e.g. the main diagram stays in its place; new pieces appear in designated free areas). Mention the area of the board (top / bottom / left half / right half / center / corner) each step uses.
- ${langRule(opts.language)}
- Output ONLY the JSON object.`;

  const user = `The student wants a lesson about this material's actual subject (IGNORE any file name).
${opts.sourceText ? `Subject line of the material: "${opts.topic}".` : `Lesson topic: "${opts.topic}".`}
Audience: a curious student (middle/high school), keep it simple but complete.
${sourceBlock(opts.sourceText, opts.sourceKind)}

Reply with ONLY the JSON object.`;

  return { system, user };
}

/* ---------------- Phase 2: DRAW (per step) ---------------- */

export function buildStepDrawPrompt(opts: {
  lessonTitle: string;
  stepIndex: number; // 0-based
  totalSteps: number;
  narration: string;
  outline: string; // all narrations + layouts, numbered
  language: 'ar' | 'en';
  sourceText?: string | null;
}): { system: string; user: string } {
  const system = `You are "Saboura", a world-class teacher drawing a lesson on a 900x560 whiteboard. For the given step you produce the ordered drawing commands that appear on the board WHILE the narration is spoken.

${DSL_SPEC}

Step-specific rules:
- Only the FIRST step (step 1 of the lesson) draws the lesson title inside a rounded rect near the top (y between 25 and 110). Every other step must NEVER repeat a title or title box — draw only this step's new content.
- Final step: draw a summary rect with 3-4 short bullet lines (text elements starting with "- ") in the free area stated by the layout plan.
- Draw like a human teacher: shape first, then its label, then the next piece. 4 to 12 elements per step.
- If this step continues a diagram (see outline), place new elements so they connect visually to what came before (use the outline and the step narration to infer positions; keep the layout tidy: main diagram center, labels near their shapes).
- Do not crowd the board: leave breathing room between pieces. Do not re-draw pieces that earlier steps already drew.`;

  const user = `Lesson: "${opts.lessonTitle}" (step ${opts.stepIndex + 1} of ${opts.totalSteps}).
Full outline with the agreed spatial plan per step (narration | layout):
${opts.outline.slice(0, 3200)}

This step's narration (what is spoken while your drawing appears): "${opts.narration}"
Follow THIS step's layout plan exactly so all steps fit together on one board.
${opts.sourceText && opts.stepIndex < 3 ? `Source material excerpt: ${opts.sourceText.slice(0, 1500)}` : ''}

Reply with ONLY this JSON shape: {"elements":[ ... ]}`;

  return { system, user };
}

/* ---------------- Follow-up ask ---------------- */

export function buildAskPrompt(opts: {
  lessonTitle: string;
  topic: string;
  language: 'ar' | 'en';
  narrations: string[];
  question: string;
  sourceText?: string | null;
}): { system: string; user: string } {
  const system = `You are "Saboura", a world-class whiteboard teacher. A student asks a follow-up question during your lesson. You answer with ONE more whiteboard step: a short narration plus drawing commands for the existing board.

${DSL_SPEC}

Extra rules for follow-up answers:
- Output ONLY valid JSON with keys {"narration":"...","clear":false,"elements":[...]}.
- "clear": set true ONLY if the board is too crowded and you need a fresh canvas.
- 4 to 12 elements: draw exactly what answers the question. Narration: 2-4 sentences answering directly, in a friendly tone.`;

  const pastNarration = opts.narrations.slice(-8).join(' | ');

  const user = `Lesson so far: "${opts.lessonTitle}" (topic: ${opts.topic}).
What you already explained (narrations in order): ${pastNarration.slice(0, 3000)}
${opts.sourceText ? `Source material excerpt: ${opts.sourceText.slice(0, 1500)}` : ''}
Student question: "${opts.question}"
${langRule(opts.language)}

Reply with ONLY the JSON object.`;

  return { system, user };
}

/** Repair common LLM JSON mistakes, then try strict parse on every candidate. */
export function extractJson(raw: string): unknown {
  if (!raw) throw new Error('empty response');
  let text = raw.trim();
  text = text.replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/i, '');
  const start = text.indexOf('{');
  if (start === -1) throw new Error('no JSON object found');
  const body = text.slice(start);
  const end = body.lastIndexOf('}');
  const candidates: string[] = [];
  if (end > 0) candidates.push(body.slice(0, end + 1));
  candidates.push(repairJson(end > 0 ? body.slice(0, end + 1) : body));
  candidates.push(closeBrackets(repairJson(body)));
  candidates.push(closeBrackets(body));
  for (const c of candidates) {
    try {
      return JSON.parse(c);
    } catch {
      // try next candidate
    }
  }
  throw new Error('no parseable JSON');
}

/** Sensible defaults for missing numeric values, keyed by DSL field name */
const FIELD_DEFAULTS: Record<string, string> = {
  x: '450', y: '300', x1: '120', y1: '120', x2: '420', y2: '320',
  cx: '450', cy: '280', r: '40', rx: '80', ry: '40',
  w: '220', h: '60', sw: '2', size: '20',
};

/** Fix common key/value corruption: "key"= v, "key="123, "key=", (missing value) */
function repairJson(s: string): string {
  return (
    s
      // "key" = value  →  "key": value
      .replace(/"([A-Za-z_]\w*)"\s*=\s*/g, '"$1": ')
      // "key="123  →  "key": 123   (colon corrupted into =" )
      .replace(/"([A-Za-z_]\w*)="(?=\d)/g, '"$1": ')
      // "key=",  or  "key="]  →  "key": <default>   (value missing entirely)
      .replace(/"([A-Za-z_]\w*)="\s*(?=[,\]}])/g, (_m, key: string) =>
        FIELD_DEFAULTS[key] !== undefined ? `"${key}": ${FIELD_DEFAULTS[key]}` : `"${key}": 0`
      )
      // "key="text  →  "key": "text
      .replace(/"([A-Za-z_]\w*)="(?=[^\d",\]}])/g, '"$1": "')
  );
}

/** Append missing closing brackets/quotes to truncated JSON. */
function closeBrackets(s: string): string {
  const stack: string[] = [];
  let inStr = false;
  let esc = false;
  for (const ch of s) {
    if (inStr) {
      if (esc) esc = false;
      else if (ch === '\\') esc = true;
      else if (ch === '"') inStr = false;
      continue;
    }
    if (ch === '"') inStr = true;
    else if (ch === '{') stack.push('}');
    else if (ch === '[') stack.push(']');
    else if (ch === '}' || ch === ']') stack.pop();
  }
  let out = s;
  if (inStr) out += '"';
  while (stack.length) out += stack.pop();
  return out;
}
