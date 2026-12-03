import { NextRequest, NextResponse } from 'next/server';
import { db, ensureSchema } from '@/lib/db';
import { getZAI } from '@/lib/zai';
import { buildAskPrompt, extractJson } from '@/lib/lesson-prompt';
import { sanitizeStep } from '@/lib/script-guard';
import type { LessonStep } from '@/lib/types';

export const maxDuration = 300;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** POST /api/lessons/[id]/ask — student asks the tutor a follow-up */
export async function POST(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  try {
    const body = await req.json();
    const question: string = (body.question || '').toString().trim().slice(0, 400);
    if (!question) return NextResponse.json({ error: 'question_required' }, { status: 400 });

    let lesson;
    try {
      await ensureSchema();
      lesson = await db.lesson.findUnique({ where: { id } });
    } catch (dbErr) {
      console.error('DB read failed:', dbErr);
      return NextResponse.json({ error: 'lesson_unavailable' }, { status: 404 });
    }
    if (!lesson) return NextResponse.json({ error: 'lesson_not_found' }, { status: 404 });

    const script = JSON.parse(lesson.script) as { title: string; steps: { narration: string }[] };
    const { system, user } = buildAskPrompt({
      lessonTitle: lesson.title,
      topic: lesson.topic,
      language: lesson.language === 'en' ? 'en' : 'ar',
      narrations: script.steps.map((s) => s.narration),
      question,
      sourceText: lesson.sourceText,
    });

    const zai = await getZAI();
    let step: LessonStep | null = null;
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        const completion = await zai.chat.completions.create({
          messages: [
            { role: 'assistant', content: system },
            {
              role: 'user',
              content:
                attempt === 0
                  ? user
                  : user + '\n\nCRITICAL: reply with ONLY the JSON object {"narration":"...","clear":false,"elements":[...]}.',
            },
          ],
          thinking: { type: 'disabled' },
        });
        const raw = completion.choices[0]?.message?.content || '';
        const parsed = extractJson(raw);
        const s = sanitizeStep(parsed);
        if (s && s.elements.length > 0) {
          step = s;
          break;
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        if (attempt < 2) await sleep(msg.includes('429') ? [8000, 20000][attempt] : 1500);
      }
    }
    if (!step) return NextResponse.json({ error: 'answer_failed' }, { status: 502 });

    // save conversation (non-fatal)
    try {
      await db.lessonMessage.create({
        data: {
          lessonId: lesson.id,
          role: 'user',
          text: question,
        },
      });
      await db.lessonMessage.create({
        data: {
          lessonId: lesson.id,
          role: 'tutor',
          text: step.narration,
          stepJson: JSON.stringify(step),
        },
      });
    } catch (dbErr) {
      console.error('DB save failed (non-fatal):', dbErr);
    }

    return NextResponse.json({ step });
  } catch (err) {
    console.error('POST ask error:', err);
    return NextResponse.json({ error: 'internal_error' }, { status: 500 });
  }
}
