// Shared types for the whiteboard lesson system

export type Lang = 'ar' | 'en';

/** A single drawing command on the 900x560 board */
export interface BoardElement {
  /** element type */
  t: 'line' | 'arrow' | 'circle' | 'ellipse' | 'rect' | 'path' | 'text';
  /** stroke color */
  c?: string;
  /** stroke width */
  sw?: number;
  /** fill color or "none" */
  f?: string;
  /** dash pattern e.g. "6 6" */
  dash?: string;
  // line / arrow
  x1?: number; y1?: number; x2?: number; y2?: number;
  // circle
  cx?: number; cy?: number; r?: number;
  // ellipse
  rx?: number; ry?: number;
  // rect
  x?: number; y?: number; w?: number; h?: number; rx?: number;
  // path
  d?: string;
  // text
  s?: string; size?: number; anchor?: 'start' | 'middle' | 'end'; bold?: boolean;
}

export interface LessonStep {
  narration: string;
  elements: BoardElement[];
  /** optional: for follow-up answers, wipe board before drawing */
  clear?: boolean;
}

export interface LessonScript {
  title: string;
  steps: LessonStep[];
}

export interface LessonSummary {
  id: string;
  title: string;
  topic: string;
  language: Lang;
  createdAt: string;
  sourceName?: string | null;
}

export interface LessonFull extends LessonSummary {
  script: LessonScript;
  sourceKind?: string | null;
  sourceText?: string | null;
}

export const BOARD_W = 900;
export const BOARD_H = 560;

/** Palette the LLM may use on the board */
export const BOARD_COLORS = {
  ink: '#1f2937',
  red: '#dc2626',
  green: '#059669',
  amber: '#d97706',
  purple: '#7c3aed',
  blue: '#0284c7',
  gray: '#6b7280',
};
