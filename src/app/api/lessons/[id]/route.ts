import { NextRequest, NextResponse } from 'next/server';
import { db, ensureSchema } from '@/lib/db';

/** GET /api/lessons/[id] — fetch one lesson with its script */
export async function GET(_req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  try {
    await ensureSchema();
    const lesson = await db.lesson.findUnique({
      where: { id },
      include: { messages: { orderBy: { createdAt: 'asc' }, take: 50 } },
    });
    if (!lesson) return NextResponse.json({ error: 'not_found' }, { status: 404 });
    return NextResponse.json({
      id: lesson.id,
      title: lesson.title,
      topic: lesson.topic,
      language: lesson.language,
      sourceName: lesson.sourceName,
      sourceKind: lesson.sourceKind,
      sourceText: lesson.sourceText,
      script: JSON.parse(lesson.script),
      messages: lesson.messages.map((m) => ({
        id: m.id,
        role: m.role,
        text: m.text,
        step: m.stepJson ? JSON.parse(m.stepJson) : null,
      })),
    });
  } catch (err) {
    console.error('GET lesson error:', err);
    return NextResponse.json({ error: 'internal_error' }, { status: 500 });
  }
}
