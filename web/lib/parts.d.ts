export interface Part {
  id: string; name: string; sys: string; q: string; every: string; diff: number; shop: number; diy: number;
  price: [number, number, number]; unit?: string; tip: string;
  bay?: boolean; inside?: boolean; under?: boolean; body?: boolean;
}
export const PARTS: Part[];
export const byId: Record<string, Part>;
export function money(n: number): string;
export function esc(s: unknown): string;
export function carLabel(v: { year?: string | null; make?: string | null; model?: string | null; trim?: string | null }): string;
