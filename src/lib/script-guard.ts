// Validation + sanitizing of LLM-generated lesson scripts
import { z } from 'zod';
import type { BoardElement, LessonScript, LessonStep } from './types';

const HEX = /^#[0-9a-fA-F]{3,8}$/;
const PALETTE = new Set([
  '#1f2937', '#dc2626', '#059669', '#d97706', '#7c3aed', '#0284c7', '#6b7280',
]);

const num = (v: unknown, min: number, max: number, fallback: number) => {
  const n = typeof v === 'number' && Number.isFinite(v) ? v : fallback;
  return Math.min(max, Math.max(min, n));
};

/** Dark fills would swallow the board; force light pastels. */
function safeFill(v: unknown): string | undefined {
  if (typeof v !== 'string' || !HEX.test(v) || v.toLowerCase() === 'none') return undefined;
  const hex = v.toLowerCase();
  let r = 0, g = 0, b = 0;
  if (hex.length === 4) {
    r = parseInt(hex[1] + hex[1], 16); g = parseInt(hex[2] + hex[2], 16); b = parseInt(hex[3] + hex[3], 16);
  } else if (hex.length >= 7) {
    r = parseInt(hex.slice(1, 3), 16); g = parseInt(hex.slice(3, 5), 16); b = parseInt(hex.slice(5, 7), 16);
  } else {
    return undefined;
  }
  const lum = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
  return lum < 0.55 ? '#f1f5f9' : hex;
}

const color = (v: unknown, fallback: string) => {
  if (typeof v === 'string' && HEX.test(v)) {
    const lower = v.toLowerCase();
    // allow any hex but map unknown saturated colors onto palette by using them as-is
    return lower;
  }
  return fallback;
};

const elementSchema = z.object({ t: z.string() }).passthrough();

/** Clamp + fix a single element into a safe BoardElement */
export function sanitizeElement(raw: unknown): BoardElement | null {
  const parsed = elementSchema.safeParse(raw);
  if (!parsed.success) return null;
  const e = parsed.data as Record<string, unknown>;
  const t = e.t;
  const ink = '#1f2937';
  const sw = () => num(e.sw, 0.5, 8, 2);
  switch (t) {
    case 'line':
    case 'arrow': {
      const el: BoardElement = {
        t: t as 'line' | 'arrow',
        x1: num(e.x1, 0, 900, 100), y1: num(e.y1, 0, 560, 100),
        x2: num(e.x2, 0, 900, 400), y2: num(e.y2, 0, 560, 100),
        c: color(e.c, ink), sw: sw(),
      };
      if (typeof e.dash === 'string') el.dash = e.dash.slice(0, 12);
      return el;
    }
    case 'circle':
      return {
        t: 'circle',
        cx: num(e.cx, 0, 900, 450), cy: num(e.cy, 0, 560, 280),
        r: num(e.r, 2, 460, 60),
        c: color(e.c, ink), sw: sw(),
        f: safeFill(e.f),
      };
    case 'ellipse':
      return {
        t: 'ellipse',
        cx: num(e.cx, 0, 900, 450), cy: num(e.cy, 0, 560, 280),
        rx: num(e.rx, 2, 470, 80), ry: num(e.ry, 2, 290, 50),
        c: color(e.c, ink), sw: sw(),
        f: safeFill(e.f),
      };
    case 'rect':
      return {
        t: 'rect',
        x: num(e.x, 0, 880, 100), y: num(e.y, 0, 540, 100),
        w: num(e.w, 4, 880, 200), h: num(e.h, 4, 540, 80),
        rx: num(e.rx, 0, 40, 8),
        c: color(e.c, ink), sw: sw(),
        f: safeFill(e.f),
      };
    case 'path': {
      let d = typeof e.d === 'string' ? e.d : '';
      // keep only sane path commands + numbers
      d = d.replace(/[^MLCQAZmlcqaz0-9.,\- eE]/g, '');
      if (!/[MLCQ]/.test(d)) return null;
      return { t: 'path', d: d.slice(0, 1200), c: color(e.c, ink), sw: sw(), f: safeFill(e.f) };
    }
    case 'text': {
      let s = typeof e.s === 'string' ? e.s.slice(0, 60) : '';
      if (!s.trim()) return null;
      // remove characters that could break layout
      s = s.replace(/[<>]/g, '');
      return {
        t: 'text',
        x: num(e.x, 0, 900, 450), y: num(e.y, 0, 560, 280),
        s,
        size: num(e.size, 10, 64, 22),
        c: color(e.c, ink),
        anchor: e.anchor === 'start' || e.anchor === 'end' ? e.anchor : 'middle',
        bold: !!e.bold,
      };
    }
    default:
      return null;
  }
}

export function sanitizeStep(raw: unknown): LessonStep | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const narration = typeof obj.narration === 'string' ? obj.narration.trim().slice(0, 600) : '';
  if (!narration) return null;
  const rawEls = Array.isArray(obj.elements) ? obj.elements : [];
  const elements: BoardElement[] = [];
  const textSpots: { x: number; y: number; n: number }[] = [];
  for (const re of rawEls) {
    const el = sanitizeElement(re);
    if (el) {
      // nudge stacked labels apart so they stay readable
      if (el.t === 'text') {
        const spot = textSpots.find((s) => Math.abs(s.x - (el.x ?? 0)) < 30 && Math.abs(s.y - (el.y ?? 0)) < 18);
        if (spot) {
          spot.n += 1;
          el.y = Math.min(545, (el.y ?? 0) + spot.n * 20);
        } else {
          textSpots.push({ x: el.x ?? 0, y: el.y ?? 0, n: 0 });
        }
      }
      elements.push(el);
    }
    if (elements.length >= 18) break;
  }
  return { narration, elements, clear: obj.clear === true ? true : undefined };
}

export function sanitizeScript(raw: unknown): LessonScript {
  const obj = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const title = typeof obj.title === 'string' && obj.title.trim() ? obj.title.trim().slice(0, 120) : 'درس جديد';
  const steps: LessonStep[] = [];
  if (Array.isArray(obj.steps)) {
    for (const s of obj.steps) {
      const st = sanitizeStep(s);
      if (st) steps.push(st);
      if (steps.length >= 10) break;
    }
  }
  return { title, steps };
}
