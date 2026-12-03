import { describe, expect, it } from 'vitest';
import { containBox, displayTrack, estLines, svgNaturalSize, table, tableHeight, text } from './omPrims';
import { pptxImageData } from './omPrimsPptx';

describe('deck primitives', () => {
  it("tracks display type the way the reference deck does: about -3.5% of the size from 21 pt up", () => {
    expect(displayTrack(84)).toBe(-3);
    expect(displayTrack(58)).toBe(-2);
    expect(displayTrack(28)).toBe(-1);
    expect(displayTrack(20)).toBe(0);
    expect(text(0, 0, 4, 1, 'Overview', 58, { face: 'display' }).track).toBe(-2);
    expect(text(0, 0, 4, 1, 'Overview', 58, { face: 'display', track: 0 }).track ?? 0).toBe(0);
    expect(text(0, 0, 4, 1, 'Body', 14).track ?? 0).toBe(0);
  });

  it('estimates wrapped lines from the box width', () => {
    expect(estLines('Short', 14, 4)).toBe(1);
    expect(estLines('A much longer heading that cannot fit on one line of a narrow card', 17, 2.4, { bold: true })).toBeGreaterThan(1);
  });

  it('fits a picture inside its box without stretching it', () => {
    expect(containBox({ x: 0, y: 0, w: 4, h: 2 }, 100, 100)).toEqual({ x: 1, y: 0, w: 2, h: 2 });
    const tall = containBox({ x: 1, y: 1, w: 2, h: 4 }, 200, 100);
    expect(tall.w).toBeCloseTo(2);
    expect(tall.h).toBeCloseTo(1);
    expect(tall.y).toBeCloseTo(2.5);
  });

  it("reads an SVG's own proportions", () => {
    expect(svgNaturalSize('<svg viewBox="0 0 1200 800"></svg>')).toEqual({ w: 1200, h: 800 });
    expect(svgNaturalSize('<svg width="300" height="150"></svg>')).toEqual({ w: 300, h: 150 });
    expect(svgNaturalSize('<div/>')).toBeNull();
  });

  it('measures a table by its rows', () => {
    const t = table({ x: 0.44, y: 2, w: 5, size: 12, colW: [3, 2], rowH: 0.4, head: ['Use', 'Amount'], body: [['Land', '$1'], ['Total', '$1']] });
    expect(t.rows.length).toBe(3);
    expect(tableHeight(t)).toBeCloseTo(1.2);
  });

  it('turns raw SVG into an image the PPTX can embed, and declines what it cannot read', () => {
    expect(pptxImageData('<svg xmlns="http://www.w3.org/2000/svg"></svg>')).toMatch(/^data:image\/svg\+xml;base64,/);
    expect(pptxImageData('data:image/jpeg;base64,AAAA')).toBe('data:image/jpeg;base64,AAAA');
    expect(pptxImageData('/home-designs/elevation.webp')).toBeNull();
  });
});
