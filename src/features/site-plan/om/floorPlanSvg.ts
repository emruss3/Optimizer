/**
 * Pure SVG floor-plan plate for OM decks — schematic room geometry with illustrative fittings, no React.
 * Geometry comes from the same HomeDesign levels used by Home Studio.
 */
import type { HomeDesign, Point, Rect } from '../housing/originalDesigns';
import { bounds, wallsFor, wallSegments, pointOn, normal } from '../housing/drawings';
import { homePlanAccessClearances, roomFurnishingSvg } from './homePlanFixtures';

function zone(name: string): string {
  if (/garage/i.test(name)) return '#dedfd7';
  if (/mech|hvac|utility/i.test(name)) return '#d8dde8';
  if (/bath|laundry|powder/i.test(name)) return '#dce9e5';
  if (/kitchen/i.test(name)) return '#efe6d4';
  if (/bedroom|guest/i.test(name)) return '#f1e4d8';
  if (/closet|storage|pantry|linen|coats|dressing/i.test(name)) return '#eae6de';
  return '#f5f1e6';
}

/** Compact label when the zone is tight — mirrors Home Studio planRoomLabel. */
function planRoomLabel(name: string, w: number, d: number): string {
  const font = Math.min(1.45, w / (name.length * 0.52 + 1), d * 0.28);
  if (font >= 0.89 && w >= 5.5 && d >= 3.5) return name;
  if (/primary bath/i.test(name)) return 'P. Bath';
  if (/shower bath/i.test(name)) return 'Bath';
  if (/\bbath\b/i.test(name)) return 'Bath';
  if (/laundry/i.test(name)) return 'Laundry';
  if (/kitchen/i.test(name)) return 'Kitchen';
  if (/powder/i.test(name)) return 'Pwd';
  if (/mech|hvac|utility/i.test(name)) return 'HVAC';
  if (/pantry/i.test(name)) return 'Pantry';
  if (/primary bedroom/i.test(name)) return 'Primary BR';
  if (/bedroom/i.test(name)) return name.replace(/bedroom/i, 'BR').trim();
  if (/closet|linen|coats|dressing|storage/i.test(name)) return name.split(/\s+/)[0]!;
  if (/garage/i.test(name)) return 'Garage';
  if (/stair|landing|entry|foyer|hall|mud/i.test(name)) return name.split(/\s+/)[0]!;
  return name.length > 9 ? name.slice(0, 8) + '…' : name;
}

function esc(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function rectSvg(r: Rect, sy: (v: number) => number, fill: string, stroke?: string): string {
  const [a, b, w, d] = r;
  return `<rect x="${a}" y="${sy(b + d)}" width="${w}" height="${d}" fill="${fill}"`
    + (stroke ? ` stroke="${stroke}" stroke-width=".18"` : '')
    + ' />';
}

/** Build a schematic floor-plan SVG string for one level of a home design. */
export function floorPlanSvg(home: HomeDesign, level = 0): string | null {
  const floor = home.levels[level];
  if (!floor) return null;
  const rooms = floor.rooms;
  const walls = wallsFor(home, level, home.attached ? ['left'] : []);
  const porches = home.porches.filter(p => (p.level ?? 0) === level);
  // One frame for the whole house so setbacks and floor sizes compare at the same scale.
  const [x, y, width, depth] = bounds([...home.levels.flatMap(l=>l.rooms), ...home.porches].map(r => r.rect));
  const sy = (v: number) => y + depth - v;

  const parts: string[] = [];
  for (const p of porches) {
    parts.push(rectSvg(p.rect, sy, '#ece8db', '#9b947f'));
  }
  for (const r of rooms) {
    parts.push(rectSvg(r.rect, sy, zone(r.name)));
  }
  const clearances=homePlanAccessClearances(walls);
  for (const r of rooms) parts.push(roomFurnishingSvg(home, level, r, sy, clearances));
  for (const w of walls) {
    for (const [a, b] of wallSegments(w)) {
      const p = pointOn(w, a);
      const q = pointOn(w, b);
      parts.push(
        `<line x1="${p[0]}" y1="${sy(p[1])}" x2="${q[0]}" y2="${sy(q[1])}"`
        + ` stroke="#36483e" stroke-width="${w.other ? 0.26 : 0.43}" />`,
      );
    }
    for (const c of w.cuts) {
      if (c.kind === 'passage') continue;
      const p = pointOn(w, c.at - c.width / 2);
      const q = pointOn(w, c.at + c.width / 2);
      const n = normal[w.face];
      if (c.kind === 'window') {
        for (const k of [-0.12, 0.12]) {
          parts.push(
            `<line x1="${p[0] + k * n[0]}" y1="${sy(p[1] + k * n[1])}"`
            + ` x2="${q[0] + k * n[0]}" y2="${sy(q[1] + k * n[1])}"`
            + ' stroke="#4d797b" stroke-width=".085" />',
          );
        }
      } else if (c.kind === 'garage') {
        parts.push(
          `<line x1="${p[0]}" y1="${sy(p[1])}" x2="${q[0]}" y2="${sy(q[1])}"`
          + ' stroke="#737e76" stroke-width=".24" />',
        );
      } else {
        const tip: Point = [p[0] - n[0] * c.width, p[1] - n[1] * c.width];
        parts.push(
          `<line x1="${p[0]}" y1="${sy(p[1])}" x2="${tip[0]}" y2="${sy(tip[1])}"`
          + ' stroke="#738279" stroke-width=".1" />',
        );
      }
    }
  }
  for (const r of rooms) {
    const [a, b, w, d] = r.rect;
    if(home.levels.length>1 && /\bstairs?\b/i.test(r.name) && Math.min(w,d)>=2.5 && Math.max(w,d)>=4.5)continue;
    const label = planRoomLabel(r.name, w, d);
    const font = Math.max(0.95, Math.min(1.45, w / (label.length * 0.52 + 1), d * 0.28));
    parts.push(
      `<text x="${a + w / 2}" y="${sy(b + d / 2)}" text-anchor="middle" dominant-baseline="middle"`
      + ` font-family="Arial, sans-serif" font-size="${font}" fill="#344339" stroke="${zone(r.name)}" stroke-width=".22" paint-order="stroke">${esc(label)}</text>`,
    );
  }
  parts.push(
    `<text x="${x + width / 2}" y="${sy(y) + 3.8}" text-anchor="middle"`
    + ' font-family="Arial, sans-serif" font-size="1.06" letter-spacing=".15" fill="#344339">STREET FACE</text>',
  );

  const vbX = x - 5;
  const vbY = -5;
  const vbW = width + 9;
  const vbH = depth + 12;
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" role="img"`
    + ` aria-label="${esc(home.name)} ${esc(floor.name)} floor plan"`
    + ` viewBox="${vbX} ${vbY} ${vbW} ${vbH}"`
    + ` width="800" height="${Math.round(800 * (vbH / vbW))}">`
    + parts.join('')
    + '</svg>'
  );
}
