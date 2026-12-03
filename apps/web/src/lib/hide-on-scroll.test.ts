import { describe, expect, it } from 'vitest';
import { nextHidden } from './hide-on-scroll';

describe('phone header hide-on-scroll', () => {
  it('is always shown near the top of the page', () => { expect(nextHidden(0, 100, true, 140)).toBe(false); });
  it('is shown when iOS rubber-band scroll goes negative', () => { expect(nextHidden(0, -30, true, 140)).toBe(false); });
  it('hides when scrolling down past the reveal zone', () => { expect(nextHidden(300, 360, false, 140)).toBe(true); });
  it('comes back as soon as the reader scrolls up', () => { expect(nextHidden(600, 580, true, 140)).toBe(false); });
  it('ignores jitter under 8px either way', () => {
    expect(nextHidden(600, 604, true, 140)).toBe(true);
    expect(nextHidden(600, 596, false, 140)).toBe(false);
  });
});
