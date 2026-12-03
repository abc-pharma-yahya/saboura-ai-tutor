'use client';

import { forwardRef, useEffect, useImperativeHandle, useRef } from 'react';
import type { BoardElement, Lang } from '@/lib/types';
import { BOARD_H, BOARD_W } from '@/lib/types';
import { createAnimator, type AnimatorHandle } from '@/lib/board-anim';

export interface BoardHandle {
  pause(): void;
  resume(): void;
  setSpeed(s: number): void;
}

interface Props {
  /** fully drawn previous steps (each array is one step's elements) */
  committed: BoardElement[][];
  /** elements of the step currently being animated */
  active: BoardElement[] | null;
  /** changes whenever a new step should animate (remounts animator) */
  activeKey: string;
  lang: Lang;
  speed: number;
  boardStyle: 'paper' | 'dark';
  autoPlay: boolean;
  onDrawDone?: () => void;
}

function arrowHeadPoints(x1: number, y1: number, x2: number, y2: number, size = 11): string {
  const a = Math.atan2(y2 - y1, x2 - x1);
  const bx = x2 - size * Math.cos(a - 0.42);
  const by = y2 - size * Math.sin(a - 0.42);
  const cx = x2 - size * Math.cos(a + 0.42);
  const cy = y2 - size * Math.sin(a + 0.42);
  return `${x2},${y2} ${bx},${by} ${cx},${cy}`;
}

/** Render an element in its final (fully drawn) state */
function CommittedEl({ e, i }: { e: BoardElement; i: number }) {
  const c = e.c || '#1f2937';
  const sw = e.sw ?? 2;
  const fill = e.f && e.f !== 'none' ? e.f : 'none';
  const fillOpacity = e.f && e.f !== 'none' ? 0.35 : undefined;
  const key = `c${i}`;
  switch (e.t) {
    case 'line':
      return <line key={key} x1={e.x1} y1={e.y1} x2={e.x2} y2={e.y2} stroke={c} strokeWidth={sw} strokeDasharray={e.dash} strokeLinecap="round" />;
    case 'arrow':
      return (
        <g key={key}>
          <line x1={e.x1} y1={e.y1} x2={e.x2} y2={e.y2} stroke={c} strokeWidth={sw} strokeLinecap="round" />
          <polygon points={arrowHeadPoints(e.x1!, e.y1!, e.x2!, e.y2!)} fill={c} />
        </g>
      );
    case 'circle':
      return <circle key={key} cx={e.cx} cy={e.cy} r={e.r} fill={fill} fillOpacity={fillOpacity} stroke={c} strokeWidth={sw} strokeDasharray={e.dash} />;
    case 'ellipse':
      return <ellipse key={key} cx={e.cx} cy={e.cy} rx={e.rx} ry={e.ry} fill={fill} fillOpacity={fillOpacity} stroke={c} strokeWidth={sw} strokeDasharray={e.dash} />;
    case 'rect':
      return <rect key={key} x={e.x} y={e.y} width={e.w} height={e.h} rx={e.rx ?? 8} fill={fill} fillOpacity={fillOpacity} stroke={c} strokeWidth={sw} strokeDasharray={e.dash} />;
    case 'path':
      return <path key={key} d={e.d} fill={fill} fillOpacity={fillOpacity} stroke={c} strokeWidth={sw} strokeDasharray={e.dash} strokeLinecap="round" strokeLinejoin="round" />;
    case 'text':
      return (
        <text key={key} x={e.x} y={e.y} fontSize={e.size ?? 22} fill={c} textAnchor={e.anchor ?? 'middle'} fontWeight={e.bold ? 700 : undefined}>
          {e.s}
        </text>
      );
    default:
      return null;
  }
}

const BoardCanvas = forwardRef<BoardHandle, Props>(function BoardCanvas(
  { committed, active, activeKey, lang, speed, boardStyle, autoPlay, onDrawDone },
  ref
) {
  const activeGroupRef = useRef<SVGGElement | null>(null);
  const animatorRef = useRef<AnimatorHandle | null>(null);
  const onDrawDoneRef = useRef(onDrawDone);
  const autoPlayRef = useRef(autoPlay);
  useEffect(() => {
    onDrawDoneRef.current = onDrawDone;
    autoPlayRef.current = autoPlay;
  }, [onDrawDone, autoPlay]);

  useEffect(() => {
    const group = activeGroupRef.current;
    if (!group) return;
    // cleanup previous
    animatorRef.current?.destroy();
    animatorRef.current = null;
    while (group.firstChild) group.removeChild(group.firstChild);
    if (!active || active.length === 0) {
      onDrawDoneRef.current?.();
      return;
    }
    const animator = createAnimator(group, active, { speed, lang, showPen: true });
    animatorRef.current = animator;
    animator.onDone(() => onDrawDoneRef.current?.());
    if (autoPlayRef.current) animator.play();
    return () => {
      animator.destroy();
      animatorRef.current = null;
    };
     
  }, [activeKey]);

  useImperativeHandle(ref, () => ({
    pause: () => animatorRef.current?.pause(),
    resume: () => animatorRef.current?.play(),
    setSpeed: (s: number) => animatorRef.current?.setSpeed(s),
  }));

  const boardBg = boardStyle === 'paper' ? '#fffdf6' : '#1e293b';
  const gridColor = boardStyle === 'paper' ? 'rgba(31,41,55,0.06)' : 'rgba(255,255,255,0.05)';
  const fontFamily =
    lang === 'ar'
      ? 'var(--font-cairo), sans-serif'
      : 'var(--font-caveat), var(--font-cairo), cursive';

  return (
    <div
      className="relative w-full overflow-hidden rounded-2xl border shadow-sm transition-colors"
      style={{
        backgroundColor: boardBg,
        borderColor: boardStyle === 'paper' ? '#e7e2d3' : '#334155',
        backgroundImage: `linear-gradient(${gridColor} 1px, transparent 1px), linear-gradient(90deg, ${gridColor} 1px, transparent 1px)`,
        backgroundSize: '28px 28px',
      }}
      dir="ltr"
      role="img"
      aria-label="whiteboard"
    >
      <svg viewBox={`0 0 ${BOARD_W} ${BOARD_H}`} className="block w-full" style={{ aspectRatio: `${BOARD_W} / ${BOARD_H}` }}>
        <g style={{ fontFamily }}>
          {boardStyle === 'dark' && (
            <g style={{ filter: 'invert(0.92) hue-rotate(180deg)' }}>
              {committed.map((step, si) => step.map((e, ei) => <CommittedEl key={`${si}-${ei}`} e={e} i={ei} />))}
            </g>
          )}
          {boardStyle === 'paper' && (
            <g>
              {committed.map((step, si) => step.map((e, ei) => <CommittedEl key={`${si}-${ei}`} e={e} i={ei} />))}
            </g>
          )}
          <g ref={activeGroupRef} style={boardStyle === 'dark' ? { filter: 'invert(0.92) hue-rotate(180deg)' } : undefined} />
        </g>
      </svg>
    </div>
  );
});

export default BoardCanvas;
