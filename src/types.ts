export type ToolType = 'pen' | 'eraser';

export interface Point {
  x: number;
  y: number;
}

export interface Stroke {
  id: string;
  points: Point[];
  color: string;
  size: number;
  isEraser: boolean;
}

export interface SnowParticle {
  id: string;
  x: number;
  y: number;
  vx: number;
  vy: number;
  alpha: number;
  color: string;
  size: number;
  swaySpeed: number;
  swayAmp: number;
  swayOffset: number;
}

export interface CursorState {
  x: number;
  y: number;
  hoveredElementId: string | null;
  hoverProgress: number; // 0 to 1 representing selection load percentage
}
