/** All geometry is in millimetres, y pointing down (SVG convention). */
export interface Pt {
  x: number;
  y: number;
}

/** A closed ring (first point is not repeated at the end). */
export type Ring = Pt[];

/** A region: one outer ring plus zero or more hole rings. */
export interface Shape {
  outer: Ring;
  holes: Ring[];
}

export interface BBox {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

export const MM_PER_IN = 25.4;
