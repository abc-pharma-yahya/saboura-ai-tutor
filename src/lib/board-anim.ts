// Whiteboard animation engine: draws elements stroke-by-stroke like a teacher
import type { BoardElement, Lang } from './types';

export interface StrokeDraw {
  kind: 'stroke';
  d: string;
  c: string;
  sw: number;
  dash?: string;
  f?: string;
  durMs: number;
  len: number;
}
export interface TextDraw {
  kind: 'text';
  x: number; y: number; s: string; size: number; c: string;
  anchor: 'start' | 'middle' | 'end';
  bold: boolean;
  durMs: number;
}
export type DrawItem = StrokeDraw | TextDraw;

const px = (n: unknown, fallback: number) => (typeof n === 'number' && Number.isFinite(n) ? n : fallback);

/** Convert any stroke element into a single path "d" */
export function elementToPath(e: BoardElement): string | null {
  switch (e.t) {
    case 'line':
    case 'arrow':
      return `M ${px(e.x1, 0)} ${px(e.y1, 0)} L ${px(e.x2, 0)} ${px(e.y2, 0)}`;
    case 'circle': {
      const r = px(e.r, 40);
      const cx = px(e.cx, 450), cy = px(e.cy, 280);
      return `M ${cx - r} ${cy} A ${r} ${r} 0 1 1 ${cx + r} ${cy} A ${r} ${r} 0 1 1 ${cx - r} ${cy}`;
    }
    case 'ellipse': {
      const rx = px(e.rx, 80), ry = px(e.ry, 50);
      const cx = px(e.cx, 450), cy = px(e.cy, 280);
      return `M ${cx - rx} ${cy} A ${rx} ${ry} 0 1 1 ${cx + rx} ${cy} A ${rx} ${ry} 0 1 1 ${cx - rx} ${cy}`;
    }
    case 'rect': {
      const x = px(e.x, 0), y = px(e.y, 0), w = px(e.w, 100), h = px(e.h, 60);
      const r = Math.min(px(e.rx, 8), w / 2, h / 2);
      return `M ${x + r} ${y} L ${x + w - r} ${y} A ${r} ${r} 0 0 1 ${x + w} ${y + r} L ${x + w} ${y + h - r} A ${r} ${r} 0 0 1 ${x + w - r} ${y + h} L ${x + r} ${y + h} A ${r} ${r} 0 0 1 ${x} ${y + h - r} L ${x} ${y + r} A ${r} ${r} 0 0 1 ${x + r} ${y} Z`;
    }
    case 'path':
      return typeof e.d === 'string' ? e.d : null;
    default:
      return null;
  }
}

function arrowHeadD(x1: number, y1: number, x2: number, y2: number, size = 11): string {
  const a = Math.atan2(y2 - y1, x2 - x1);
  const bx = x2 - size * Math.cos(a - 0.42);
  const by = y2 - size * Math.sin(a - 0.42);
  const cx = x2 - size * Math.cos(a + 0.42);
  const cy = y2 - size * Math.sin(a + 0.42);
  return `M ${x2} ${y2} L ${bx} ${by} L ${cx} ${cy} Z`;
}

/** Build an ordered list of drawable items (with per-item durations) from elements */
export function buildTimeline(elements: BoardElement[], speed = 1): { items: DrawItem[]; totalMs: number } {
  const items: DrawItem[] = [];
  let cursor = 0; // ms
  const GAP = 110;

  for (const e of elements) {
    if (e.t === 'text') {
      const dur = 300;
      items.push({
        kind: 'text',
        x: px(e.x, 450), y: px(e.y, 280),
        s: e.s || '', size: px(e.size, 22),
        c: e.c || '#1f2937',
        anchor: e.anchor || 'middle',
        bold: !!e.bold,
        durMs: dur,
      });
      cursor += dur + GAP;
      continue;
    }
    let d = elementToPath(e);
    if (!d) continue;
    const c = e.c || '#1f2937';
    const sw = px(e.sw, 2);
    const hasDash = typeof e.dash === 'string' && e.dash.length > 0;
    if (e.t === 'arrow') {
      // main line then head (head drawn fast after line)
      const x1 = px(e.x1, 0), y1 = px(e.y1, 0), x2 = px(e.x2, 0), y2 = px(e.y2, 0);
      const mainLen = Math.hypot(x2 - x1, y2 - y1) || 1;
      const dur = clampDur(mainLen / 0.5);
      items.push({ kind: 'stroke', d, c, sw, f: undefined, durMs: dur, len: mainLen });
      cursor += dur;
      const headLen = 40;
      const headDur = clampDur(180);
      items.push({
        kind: 'stroke',
        d: arrowHeadD(x1, y1, x2, y2),
        c, sw: 1.5, f: c, durMs: headDur, len: headLen,
      });
      cursor += headDur + GAP;
      continue;
    }
    if (hasDash) {
      // dashed (highlight) gestures: quick fade-in reveal
      const dur = 380;
      items.push({ kind: 'stroke', d, c, sw, dash: e.dash, f: undefined, durMs: dur, len: 100 });
      cursor += dur + GAP;
      continue;
    }
    // estimate length from path commands (approx via numbers? use canvas measure later at runtime)
    const approxLen = estimatePathLength(d);
    const dur = clampDur(approxLen / 0.5);
    items.push({ kind: 'stroke', d, c, sw, f: e.f && e.f !== 'none' ? e.f : undefined, durMs: dur, len: approxLen });
    cursor += dur + GAP;
  }
  if (items.length > 0) cursor -= GAP;
  return { items, totalMs: Math.max(400, cursor / speed) };
}

function clampDur(ms: number) {
  return Math.min(2400, Math.max(160, ms));
}

/** Rough path length without DOM (M/L/A/C/Q/Z) */
function estimatePathLength(d: string): number {
  try {
    const tokens = d.match(/[MLAQZC]|-?\d*\.?\d+(?:e-?\d+)?/gi) || [];
    let i = 0;
    let cur: [number, number] = [0, 0];
    let start: [number, number] = [0, 0];
    let total = 0;
    while (i < tokens.length) {
      const cmd = tokens[i].toUpperCase();
      if (cmd === 'M') {
        cur = [parseFloat(tokens[i + 1]), parseFloat(tokens[i + 2])];
        start = [...cur] as [number, number];
        i += 3;
      } else if (cmd === 'L') {
        const nx = parseFloat(tokens[i + 1]), ny = parseFloat(tokens[i + 2]);
        total += Math.hypot(nx - cur[0], ny - cur[1]);
        cur = [nx, ny];
        i += 3;
      } else if (cmd === 'C') {
        // polyline approx through control points
        const c1 = [parseFloat(tokens[i + 1]), parseFloat(tokens[i + 2])];
        const c2 = [parseFloat(tokens[i + 3]), parseFloat(tokens[i + 4])];
        const nx = parseFloat(tokens[i + 5]), ny = parseFloat(tokens[i + 6]);
        total += Math.hypot(c1[0] - cur[0], c1[1] - cur[1]);
        total += Math.hypot(c2[0] - c1[0], c2[1] - c1[1]);
        total += Math.hypot(nx - c2[0], ny - c2[1]);
        cur = [nx, ny];
        i += 7;
      } else if (cmd === 'Q') {
        const c1 = [parseFloat(tokens[i + 1]), parseFloat(tokens[i + 2])];
        const nx = parseFloat(tokens[i + 3]), ny = parseFloat(tokens[i + 4]);
        total += Math.hypot(c1[0] - cur[0], c1[1] - cur[1]) * 0.75 + Math.hypot(nx - c1[0], ny - c1[1]) * 0.75;
        cur = [nx, ny];
        i += 5;
      } else if (cmd === 'A') {
        const rx = Math.abs(parseFloat(tokens[i + 1])) || 1;
        const ry = Math.abs(parseFloat(tokens[i + 2])) || 1;
        // chord * heuristic factor
        const nx = parseFloat(tokens[i + 6]), ny = parseFloat(tokens[i + 7]);
        const chord = Math.hypot(nx - cur[0], ny - cur[1]);
        total += Math.max(chord, ((rx + ry) / 2) * (Math.PI / 2));
        cur = [nx, ny];
        i += 8;
      } else if (cmd === 'Z') {
        total += Math.hypot(start[0] - cur[0], start[1] - cur[1]);
        cur = [...start] as [number, number];
        i += 1;
      } else {
        i += 1;
      }
    }
    return Math.max(10, total);
  } catch {
    return 300;
  }
}

export interface AnimatorHandle {
  play(): void;
  pause(): void;
  setSpeed(s: number): void;
  readonly totalMs: number;
  /** resolves when the step finished drawing (respects speed & pauses) */
  onDone(cb: () => void): void;
  destroy(): void;
}

/**
 * Creates an animator that renders `elements` into `group` progressively.
 * Uses rAF + stroke-dash technique; dashed strokes fade in; texts fade in.
 */
export function createAnimator(
  group: SVGGElement,
  elements: BoardElement[],
  opts: { speed?: number; lang: Lang; showPen?: boolean } = {}
): AnimatorHandle {
  const speed0 = opts.speed || 1;
  const { items, totalMs } = buildTimeline(elements, speed0);
  const nodes: (SVGElement | null)[] = [];
  const lens: number[] = [];
  const starts: number[] = [];
  let cursor = 0;
  const GAP = 110 / speed0;

  const NS = 'http://www.w3.org/2000/svg';

  for (const item of items) {
    starts.push(cursor);
    if (item.kind === 'stroke') {
      const p = document.createElementNS(NS, 'path');
      p.setAttribute('d', item.d);
      p.setAttribute('fill', item.f && item.f !== 'none' ? item.f : 'none');
      p.setAttribute('stroke', item.c);
      p.setAttribute('stroke-width', String(item.sw));
      p.setAttribute('stroke-linecap', 'round');
      p.setAttribute('stroke-linejoin', 'round');
      p.setAttribute('opacity', '0');
      if (item.dash) p.setAttribute('stroke-dasharray', item.dash);
      group.appendChild(p);
      nodes.push(p);
      // measure real length once in DOM
      let realLen = item.len;
      try {
        realLen = p.getTotalLength();
      } catch {
        /* keep estimate */
      }
      lens.push(realLen);
      if (!item.dash) {
        p.setAttribute('stroke-dasharray', String(realLen));
        p.setAttribute('stroke-dashoffset', String(realLen));
        p.setAttribute('opacity', '1');
      }
      cursor += item.durMs / speed0 + GAP;
    } else {
      const t = document.createElementNS(NS, 'text');
      t.setAttribute('x', String(item.x));
      t.setAttribute('y', String(item.y));
      t.setAttribute('font-size', String(item.size));
      t.setAttribute('fill', item.c);
      t.setAttribute('text-anchor', item.anchor);
      t.setAttribute('opacity', '0');
      if (item.bold) t.setAttribute('font-weight', '700');
      t.setAttribute('font-family', opts.lang === 'ar' ? 'var(--font-cairo), sans-serif' : 'var(--font-caveat), var(--font-cairo), cursive');
      t.textContent = item.s;
      group.appendChild(t);
      nodes.push(t);
      lens.push(0);
      cursor += item.durMs / speed0 + GAP;
    }
  }
  const total = Math.max(400, cursor - GAP);

  // pen indicator
  let pen: SVGCircleElement | null = null;
  if (opts.showPen !== false) {
    pen = document.createElementNS(NS, 'circle');
    pen.setAttribute('r', '5');
    pen.setAttribute('fill', '#f59e0b');
    pen.setAttribute('opacity', '0');
    group.appendChild(pen);
  }

  let t0 = 0; // local time within step
  let rafId = 0;
  let lastTs = 0;
  let playing = false;
  let speed = speed0;
  let doneFired = false;
  let doneCb: (() => void) | null = null;
  let remainingMs = total; // adjusted when speed changes

  function frame(ts: number) {
    if (!playing) return;
    const dt = lastTs ? ts - lastTs : 0;
    lastTs = ts;
    t0 += dt;
    render();
    if (t0 >= remainingMs) {
      playing = false;
      if (!doneFired) {
        doneFired = true;
        if (pen) pen.setAttribute('opacity', '0');
        doneCb?.();
      }
      return;
    }
    rafId = requestAnimationFrame(frame);
  }

  function render() {
    let activeStroke: { node: SVGPathElement; len: number; p: number } | null = null;
    for (let i = 0; i < nodes.length; i++) {
      const node = nodes[i];
      if (!node) continue;
      const local = t0 - starts[i];
      const item = items[i];
      if (local < 0) {
        // not started yet — ensure hidden
        if (item.kind === 'text') node.setAttribute('opacity', '0');
        continue;
      }
      const p = Math.min(1, local / (item.durMs / speed));
      if (item.kind === 'stroke') {
        const len = lens[i];
        if (item.dash) {
          node.setAttribute('opacity', String(Math.min(1, p * 1.4)));
        } else {
          node.setAttribute('stroke-dashoffset', String(len * (1 - p)));
          node.setAttribute('opacity', '1');
          if (p < 1) activeStroke = { node: node as SVGPathElement, len, p };
        }
        // fade fill in after stroke completes
        if (item.f && item.f !== 'none') {
          const fp = Math.min(1, Math.max(0, (t0 - starts[i] - item.durMs / speed) / 300));
          node.setAttribute('fill-opacity', String(fp === 1 && item.f ? 0.35 : fp * 0.35));
        }
      } else {
        node.setAttribute('opacity', String(p));
      }
    }
    if (pen) {
      if (activeStroke) {
        try {
          const pt = activeStroke.node.getPointAtLength(activeStroke.len * activeStroke.p);
          pen.setAttribute('cx', String(pt.x));
          pen.setAttribute('cy', String(pt.y));
          pen.setAttribute('opacity', '0.9');
        } catch {
          pen.setAttribute('opacity', '0');
        }
      } else {
        pen.setAttribute('opacity', '0');
      }
    }
  }

  const handle: AnimatorHandle = {
    play() {
      if (doneFired) return;
      playing = true;
      lastTs = 0;
      rafId = requestAnimationFrame(frame);
    },
    pause() {
      playing = false;
      cancelAnimationFrame(rafId);
      if (pen) pen.setAttribute('opacity', '0');
    },
    setSpeed(s: number) {
      // re-scale remaining timeline so current progress is preserved
      const progress = remainingMs > 0 ? t0 / remainingMs : 0;
      speed = s;
      remainingMs = total / speed;
      t0 = progress * remainingMs;
    },
    get totalMs() {
      return remainingMs;
    },
    onDone(cb) {
      doneCb = cb;
    },
    destroy() {
      playing = false;
      cancelAnimationFrame(rafId);
      while (group.firstChild) group.removeChild(group.firstChild);
    },
  };
  return handle;
}
