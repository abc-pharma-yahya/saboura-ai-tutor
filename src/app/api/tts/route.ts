import { NextRequest, NextResponse } from 'next/server';
import { getZAI } from '@/lib/zai';

export const maxDuration = 120;

// in-memory cache keyed by text+voice+speed (best effort; resets per instance)
const cache = new Map<string, Buffer>();
const CACHE_MAX = 200;

function cacheKey(text: string, voice: string, speed: number) {
  return `${voice}|${speed}|${text}`;
}

/**
 * POST /api/tts  { text, voice?, speed?, lang? }
 * Returns audio/x-wav binary. Text is chunked at 950 chars and concatenated.
 */
export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    let text: string = (body.text || '').toString().trim();
    const lang: 'ar' | 'en' = body.lang === 'en' ? 'en' : 'ar';
    const voice: string = (body.voice || (lang === 'en' ? 'jam' : 'tongtong')).toString();
    const speedRaw = Number(body.speed);
    const speed = Number.isFinite(speedRaw) ? Math.min(2, Math.max(0.5, speedRaw)) : 1;

    if (!text) return NextResponse.json({ error: 'text_required' }, { status: 400 });

    // TTS API caps input at 1024 chars — chunk on sentence boundaries
    const chunks: string[] = [];
    const sentences = text.split(/(?<=[.!?؟।\n])/g);
    let cur = '';
    for (const s of sentences) {
      if ((cur + s).length <= 950) cur += s;
      else {
        if (cur.trim()) chunks.push(cur.trim());
        cur = s.length > 950 ? '' : s;
        if (s.length > 950) {
          // hard-split very long sentence
          for (let i = 0; i < s.length; i += 950) chunks.push(s.slice(i, i + 950).trim());
        }
      }
    }
    if (cur.trim()) chunks.push(cur.trim());
    if (chunks.length === 0) chunks.push(text.slice(0, 950));

    const key = cacheKey(chunks.join('§'), voice, speed);
    const cached = cache.get(key);
    if (cached) {
      return new NextResponse(new Uint8Array(cached), {
        headers: { 'Content-Type': 'audio/wav', 'Cache-Control': 'no-store' },
      });
    }

    const zai = await getZAI();
    const buffers: Buffer[] = [];
    for (const chunk of chunks.slice(0, 4)) {
      const response = await zai.audio.tts.create({
        input: chunk,
        voice,
        speed,
        response_format: 'wav',
        stream: false,
      });
      const arrayBuffer = await response.arrayBuffer();
      buffers.push(Buffer.from(new Uint8Array(arrayBuffer)));
    }
    const audio = buffers.length === 1 ? buffers[0] : concatWav(buffers);

    if (cache.size >= CACHE_MAX) cache.clear();
    cache.set(key, audio);

    return new NextResponse(new Uint8Array(audio), {
      headers: { 'Content-Type': 'audio/wav', 'Cache-Control': 'no-store' },
    });
  } catch (err) {
    console.error('TTS error:', err);
    return NextResponse.json({ error: 'tts_failed' }, { status: 502 });
  }
}

/** Naive WAV concatenation: keep first header, append PCM data from the rest. */
function concatWav(parts: Buffer[]): Buffer {
  if (parts.length === 0) return Buffer.alloc(0);
  const first = parts[0];
  // find "data" chunk offset in first file
  const dataIdx = first.indexOf('data');
  if (dataIdx === -1) return parts[0];
  const header = first.subarray(0, dataIdx + 8);
  let dataSize = first.readUInt32LE(dataIdx + 4);
  let body = first.subarray(dataIdx + 8, dataIdx + 8 + dataSize);
  for (const p of parts.slice(1)) {
    const idx = p.indexOf('data');
    if (idx === -1) continue;
    const size = p.readUInt32LE(idx + 4);
    body = Buffer.concat([body, p.subarray(idx + 8, idx + 8 + size)]);
    dataSize += size;
  }
  header.writeUInt32LE(dataSize, dataIdx + 4);
  // fix RIFF chunk size at byte 4
  header.writeUInt32LE(36 + dataSize, 4);
  return Buffer.concat([header, body]);
}
