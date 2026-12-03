import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const css = readFileSync(join(__dirname, 'globals.css'), 'utf8');
const token = (name: string) => {
  const hex = css.match(new RegExp(`--color-${name}:\\s*#([0-9a-f]{6})`, 'i'))?.[1];
  if (!hex) throw new Error(`token ${name} not found`);
  return [0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16));
};
const luminance = (rgb: number[]) => {
  const [r, g, b] = rgb.map((v) => { const c = v / 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; });
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
};
const contrast = (a: string, b: string) => {
  const [x, y] = [luminance(token(a)), luminance(token(b))].sort((m, n) => n - m);
  return (x! + 0.05) / (y! + 0.05);
};

describe('palette contrast (WCAG AA, 4.5:1 for text)', () => {
  it('keeps text readable on the light page and on the dark in-page panels', () => {
    expect(contrast('ink', 'paper')).toBeGreaterThanOrEqual(4.5);
    expect(contrast('muted', 'paper')).toBeGreaterThanOrEqual(4.5);
    expect(contrast('accent-700', 'paper')).toBeGreaterThanOrEqual(4.5);
    expect(contrast('accent-300', 'navy-950')).toBeGreaterThanOrEqual(4.5); // "At destination port" on the shipment lane
    expect(contrast('hi-400', 'navy-950')).toBeGreaterThanOrEqual(4.5);
  });
});
