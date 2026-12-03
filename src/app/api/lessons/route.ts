import { NextRequest, NextResponse } from 'next/server';
import { db, ensureSchema } from '@/lib/db';
import { getZAI } from '@/lib/zai';
import { buildPlanPrompt, buildStepDrawPrompt, extractJson, sourceBlock } from '@/lib/lesson-prompt';
import { extractPdfText, describeImage } from '@/lib/extract';
import { sanitizeScript, sanitizeStep } from '@/lib/script-guard';
import type { BoardElement, Lang, LessonSummary } from '@/lib/types';

export const maxDuration = 300;

/** GET /api/lessons — recent lessons */
export async function GET() {
  try {
    await ensureSchema();
    const lessons = await db.lesson.findMany({
      orderBy: { createdAt: 'desc' },
      take: 12,
      select: { id: true, title: true, topic: true, language: true, createdAt: true, sourceName: true },
    });
    const summaries: LessonSummary[] = lessons.map((l) => ({
      id: l.id,
      title: l.title,
      topic: l.topic,
      language: (l.language === 'en' ? 'en' : 'ar') as Lang,
      createdAt: l.createdAt.toISOString(),
      sourceName: l.sourceName,
    }));
    return NextResponse.json({ lessons: summaries });
  } catch {
    // DB unavailable: empty list is fine
    return NextResponse.json({ lessons: [] });
  }
}

interface PlanResult {
  title: string;
  narrations: string[];
  layouts: string[];
}

/** Run an async mapper with bounded concurrency (avoid API 429s). */
async function mapWithConcurrency<T, R>(
  items: T[],
  limit: number,
  fn: (item: T, index: number) => Promise<R>
): Promise<R[]> {
  const results: R[] = new Array(items.length);
  let next = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (next < items.length) {
      const my = next++;
      results[my] = await fn(items[my], my);
    }
  });
  await Promise.all(workers);
  return results;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function generatePlan(
  zai: Awaited<ReturnType<typeof getZAI>>,
  system: string,
  user: string
): Promise<PlanResult> {
  for (let attempt = 0; attempt < 4; attempt++) {
    try {
      const completion = await zai.chat.completions.create({
        messages: [
          { role: 'assistant', content: system },
          {
            role: 'user',
            content:
              attempt === 0
                ? user
                : user + '\n\nCRITICAL: reply with ONLY the JSON object {"title":"...","steps":[{"narration":"..."}]}',
          },
        ],
        thinking: { type: 'disabled' },
      });
      const raw = completion.choices[0]?.message?.content || '';
      const parsed = extractJson(raw) as { title?: string; steps?: { narration?: string; layout?: string }[] };
      const valid = (parsed.steps || [])
        .map((s) => ({
          narration: typeof s.narration === 'string' ? s.narration.trim().slice(0, 600) : '',
          layout: typeof s.layout === 'string' ? s.layout.trim().slice(0, 240) : '',
        }))
        .filter((s) => s.narration)
        .slice(0, 9);
      const title = (typeof parsed.title === 'string' && parsed.title.trim() ? parsed.title.trim() : '').slice(0, 120);
      if (valid.length >= 3) {
        return {
          title: title || valid[0].narration.slice(0, 60),
          narrations: valid.map((s) => s.narration),
          layouts: valid.map((s) => s.layout),
        };
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (attempt < 3) await sleep(msg.includes('429') ? [10000, 25000, 50000][attempt] : 2000);
    }
  }
  throw new Error('plan_failed');
}

async function generateStepElements(
  zai: Awaited<ReturnType<typeof getZAI>>,
  params: {
    lessonTitle: string;
    stepIndex: number;
    totalSteps: number;
    narration: string;
    outline: string;
    language: Lang;
    sourceText?: string | null;
  }
): Promise<BoardElement[]> {
  const { system, user } = buildStepDrawPrompt(params);
  for (let attempt = 0; attempt < 4; attempt++) {
    try {
      const completion = await zai.chat.completions.create({
        messages: [
          { role: 'assistant', content: system },
          {
            role: 'user',
            content:
              attempt === 0
                ? user
                : user + '\n\nCRITICAL: reply with ONLY the JSON object {"elements":[...]}',
          },
        ],
        thinking: { type: 'disabled' },
      });
      const raw = completion.choices[0]?.message?.content || '';
      const parsed = extractJson(raw) as { elements?: unknown[] };
      const step = sanitizeStep({ narration: params.narration, elements: parsed.elements || [] });
      if (step && step.elements.length > 0) return step.elements;
    } catch (err) {
      // 429 / transient → back off and retry
      const msg = err instanceof Error ? err.message : String(err);
      if (attempt < 3) await sleep(msg.includes('429') ? [8000, 20000, 40000][attempt] : 2000);
    }
  }
  // graceful fallback: one label so the board is never empty
  return [
    { t: 'text', x: 450, y: 280, s: params.narration.slice(0, 28), size: 22, anchor: 'middle' as const },
  ];
}

/** POST /api/lessons — create a lesson from a topic + optional uploaded file */
export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const topic: string = (body.topic || '').toString().trim().slice(0, 300);
    const language: Lang = body.language === 'en' ? 'en' : 'ar';
    const sourceKind: string | null = ['pdf', 'image'].includes(body.sourceKind) ? body.sourceKind : null;
    const sourceName: string | null = (body.sourceName || '').toString().slice(0, 120) || null;
    const fileBase64: string | null = (body.fileBase64 || '').toString() || null;

    if (!topic && !fileBase64) {
      return NextResponse.json({ error: 'topic_or_file_required' }, { status: 400 });
    }

    // 1. Extract source material
    let sourceText: string | null = null;
    if (fileBase64 && sourceKind) {
      const buffer = Buffer.from(fileBase64, 'base64');
      if (buffer.length > 8 * 1024 * 1024) {
        return NextResponse.json({ error: 'file_too_large' }, { status: 413 });
      }
      try {
        if (sourceKind === 'pdf') {
          const text = await extractPdfText(buffer);
          sourceText = text && text.length > 40 ? text.slice(0, 9000) : null;
        } else if (sourceKind === 'image') {
          const mime = body.sourceMime || 'image/jpeg';
          sourceText = await describeImage(buffer.toString('base64'), mime, language);
        }
      } catch (err) {
        console.error('file extraction failed (continuing without it):', err);
      }
    }

    const displayTopic =
      topic ||
      (sourceText
        ? sourceText.split('\n').find((l) => l.trim().length > 8)?.trim().slice(0, 80) ||
          sourceName ||
          (language === 'ar' ? 'الدرس المرفوع' : 'Uploaded material')
        : sourceName || (language === 'ar' ? 'الدرس المرفوع' : 'Uploaded material'));
    const zai = await getZAI();

    // 2. Phase 1: plan the lesson
    const plan = await buildPlanPrompt({ topic: displayTopic, language, sourceText, sourceKind });
    const { title, narrations, layouts } = await generatePlan(zai, plan.system, plan.user);

    // 3. Phase 2: draw every step (bounded concurrency, 2 at a time)
    const outline = narrations
      .map((n, i) => `${i + 1}. ${n}${layouts[i] ? ` | layout: ${layouts[i]}` : ''}`)
      .join('\n');
    const elementsPerStep = await mapWithConcurrency(narrations, 2, (narration, stepIndex) =>
      generateStepElements(zai, {
        lessonTitle: title,
        stepIndex,
        totalSteps: narrations.length,
        narration,
        outline,
        language,
        sourceText,
      })
    );

    const script = sanitizeScript({
      title,
      steps: narrations.map((narration, i) => ({
        narration,
        elements: elementsPerStep[i],
      })),
    });
    if (script.steps.length < 2) {
      return NextResponse.json({ error: 'lesson_generation_failed' }, { status: 502 });
    }

    // 4. Persist (non-fatal if DB unavailable)
    let id: string | null = null;
    try {
      await ensureSchema();
      const saved = await db.lesson.create({
        data: {
          title: script.title,
          topic: displayTopic,
          language,
          sourceKind,
          sourceName,
          sourceText: sourceText?.slice(0, 12000) ?? null,
          script: JSON.stringify(script),
        },
      });
      id = saved.id;
    } catch (dbErr) {
      console.error('DB save failed (non-fatal):', dbErr);
    }

    return NextResponse.json({ id, title: script.title, script });
  } catch (err) {
    console.error('POST /api/lessons error:', err instanceof Error ? err.message : err);
    return NextResponse.json({ error: 'internal_error' }, { status: 500 });
  }
}
