// Sheet A-04, street profiles (audit 99ebcc9, item 3: "prove matching sections/export and quantities"): the designed
// streets the Profile tab lists and the 3D view stands on, existing and finished grade with their checks, and the
// earthwork of the same grading, on the exhibit set's own page and title block.
import type { DrawingScene } from './types';
import { SHEET_SIZES, viewSheetLayout, type SheetSize, type SheetTitle } from './sheetSvg';
import { designAssumptions, stationText, type DesignedStreetReport, type Earthwork } from '../render3d/streetProfileReport';

const INK = '#1f2328';
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const r2 = (n: number) => Math.round(n * 100) / 100;

/** The longest streets first, as many as fit legibly on one sheet. */
export const PROFILES_PER_SHEET = 4;

export function renderProfileSheet(
  scene: DrawingScene, title: SheetTitle, size: SheetSize,
  reports: DesignedStreetReport[], earthwork: Earthwork | null, revision: string | null,
): { svg: string; widthPt: number; heightPt: number; drawn: number; omitted: number } {
  const { wIn, hIn } = SHEET_SIZES[size];
  const { widthPt: W, heightPt: H, image } = viewSheetLayout(size);
  const M = image.x;
  const out: string[] = [];
  out.push(`<svg xmlns="http://www.w3.org/2000/svg" width="${wIn}in" height="${hIn}in" viewBox="0 0 ${W} ${H}" font-family="Inter, 'Helvetica Neue', Helvetica, Arial, sans-serif" data-sheet="A-04" data-scene-key="${esc(scene.identity.key)}" data-revision="${esc(scene.identity.planRevision)}">`);
  out.push(`<rect width="${W}" height="${H}" fill="#ffffff"/>`);
  out.push(`<rect x="${M}" y="${M}" width="${r2(W - 2 * M)}" height="${r2(H - 2 * M)}" fill="none" stroke="${INK}" stroke-width="1"/>`);
  const by = image.y + image.h;
  out.push(`<line x1="${M}" y1="${r2(by)}" x2="${r2(W - M)}" y2="${r2(by)}" stroke="${INK}" stroke-width="1"/>`);

  const shown = [...reports].sort((a, b) => b.lengthFt - a.lengthFt).slice(0, PROFILES_PER_SHEET);
  const ewH = earthwork ? 16 : 0;
  const bandH = shown.length ? (image.h - ewH - 8) / shown.length : 0;
  shown.forEach((d, n) => {
    const top = image.y + 6 + n * bandH, left = image.x + 52, right = image.x + image.w - 14;
    const plotTop = top + 14, plotBottom = top + bandH - 26, plotW = right - left, plotH = Math.max(20, plotBottom - plotTop);
    const zs = d.stations.flatMap(s => [s.egFt, s.fgFt]);
    const lo = Math.min(...zs), hi = Math.max(...zs), pad = Math.max(2, (hi - lo) * 0.12);
    const zLo = lo - pad, zHi = hi + pad, L = Math.max(1, d.lengthFt);
    const sx = (s: number) => r2(left + (s / L) * plotW);
    const sy = (z: number) => r2(plotBottom - ((z - zLo) / (zHi - zLo)) * plotH);
    const exag = (plotH / (zHi - zLo)) / (plotW / L);
    const line = (k: 'egFt' | 'fgFt') => d.stations.map((s, i) => `${i ? 'L' : 'M'}${sx(s.stationFt)},${sy(s[k])}`).join(' ');
    const band = `${line('egFt')} ${[...d.stations].reverse().map(s => `L${sx(s.stationFt)},${sy(s.fgFt)}`).join(' ')} Z`;
    const failed = d.checks.filter(c => !c.ok);
    out.push(`<g data-role="street-profile" data-street="${esc(d.id)}" data-ok="${failed.length ? 'false' : 'true'}">`);
    out.push(`<text x="${r2(image.x + 8)}" y="${r2(top + 9)}" font-size="7.4" font-weight="700" fill="${INK}">${esc(`${d.name}${d.privateLane ? ' (private lane)' : ''}`)}</text>`);
    out.push(`<text x="${r2(image.x + 8 + 150)}" y="${r2(top + 9)}" font-size="6" fill="#4b5158">${esc(`${d.lengthFt.toLocaleString()} ft · steepest ${d.maxGradePct}% of ${d.limitPct}% · K crest ${d.minKCrest ?? '—'} / sag ${d.minKSag ?? '—'} · cut ${d.deepestCutFt} ft · fill ${d.deepestFillFt} ft · ${failed.length ? `${failed.length} check${failed.length === 1 ? '' : 's'} to resolve: ${failed.map(c => c.label).join('; ')}` : 'all checks met'}`)}</text>`);
    out.push(`<rect x="${r2(left)}" y="${r2(plotTop)}" width="${r2(plotW)}" height="${r2(plotH)}" fill="#fafaf9" stroke="#d6d3d1" stroke-width="0.5"/>`);
    const zStep = zHi - zLo > 30 ? 10 : zHi - zLo > 12 ? 5 : 2;
    for (let z = Math.ceil(zLo / zStep) * zStep; z <= zHi; z += zStep) {
      out.push(`<line x1="${r2(left)}" x2="${r2(right)}" y1="${sy(z)}" y2="${sy(z)}" stroke="#e7e5e4" stroke-width="0.4"/><text x="${r2(left - 3)}" y="${r2(sy(z) + 2)}" font-size="5" text-anchor="end" fill="#78716c">${z}</text>`);
    }
    const step = L > 1500 ? 200 : 100;
    for (let s = 0; s <= L; s += step) {
      out.push(`<line x1="${sx(s)}" x2="${sx(s)}" y1="${r2(plotTop)}" y2="${r2(plotBottom)}" stroke="#e7e5e4" stroke-width="0.4"/><text x="${sx(s)}" y="${r2(plotBottom + 7)}" font-size="5" text-anchor="middle" fill="#78716c">${stationText(s)}</text>`);
    }
    out.push(`<path d="${band}" fill="#a8a29e" fill-opacity="0.22"/>`);
    out.push(`<path d="${line('egFt')}" fill="none" stroke="#92400e" stroke-width="0.9" stroke-dasharray="3 2" data-role="existing"/>`);
    out.push(`<path d="${line('fgFt')}" fill="none" stroke="#1d4ed8" stroke-width="1.3" data-role="designed"/>`);
    let lastLabel = -Infinity;
    for (const j of [...d.junctions].sort((a, b) => a.stationFt - b.stationFt)) {
      const at = sx(j.stationFt);
      // a label that would print on the one before it is left to the line alone
      const label = at - lastLabel > 70 ? `<text x="${r2(Math.min(at + 2, right - 60))}" y="${r2(plotTop + 6)}" font-size="4.8" fill="#1d4ed8">${esc(j.withName)}</text>` : '';
      if (label) lastLabel = at;
      out.push(`<line x1="${at}" x2="${at}" y1="${r2(plotTop)}" y2="${r2(plotBottom)}" stroke="#1d4ed8" stroke-width="0.5" stroke-dasharray="1.5 1.5"/>${label}`);
    }
    out.push(`<text x="${r2(right)}" y="${r2(plotBottom + 15)}" font-size="4.8" text-anchor="end" fill="#a8a29e">${esc(`station (ft) · elevation NAVD88 (ft) · vertical exaggeration ${exag >= 10 ? Math.round(exag) : exag.toFixed(1)}× · dashed existing, solid designed, shaded cut/fill`)}</text>`);
    out.push('</g>');
  });
  if (!shown.length) out.push(`<text x="${r2(W / 2)}" y="${r2(image.y + image.h / 2)}" font-size="10" text-anchor="middle" fill="#7a8087">No designed street on this plan to profile.</text>`);
  if (earthwork) {
    const net = earthwork.netCy > 0 ? `${earthwork.netCy.toLocaleString()} cy import` : earthwork.netCy < 0 ? `${(-earthwork.netCy).toLocaleString()} cy export` : 'balanced';
    out.push(`<text x="${r2(image.x + 8)}" y="${r2(image.y + image.h - 6)}" font-size="6.6" font-weight="600" fill="${INK}" data-role="earthwork">${esc(`Earthwork (the grading shown in 3D and on A-03): cut ${earthwork.cutCy.toLocaleString()} cy · fill ${earthwork.fillCy.toLocaleString()} cy · net ${net} · in the streets: cut ${earthwork.streetCutCy.toLocaleString()} / fill ${earthwork.streetFillCy.toLocaleString()} cy · ${earthwork.disturbedAcres} ac regraded · ${earthwork.cellFt}-ft lattice, no topsoil strip, swell or shrink`)}</text>`);
  }
  const omitted = Math.max(0, reports.length - shown.length);
  const tx = M + 16;
  out.push(`<text x="${tx}" y="${r2(by + 22)}" font-size="6.2" font-weight="700" letter-spacing="1.1" fill="#7a8087">STREET PROFILES · ASSUMED DESIGN</text>`);
  out.push(`<text x="${tx}" y="${r2(by + 42)}" font-size="16" font-weight="700" fill="${INK}">${esc(title.project)}</text>`);
  if (title.subtitle) out.push(`<text x="${tx}" y="${r2(by + 54)}" font-size="7.5" fill="#4b5158">${esc(title.subtitle.length > 110 ? title.subtitle.slice(0, 108) + '…' : title.subtitle)}</text>`);
  out.push(`<text x="${r2(W - M - 14)}" y="${r2(by + 44)}" font-size="20" font-weight="700" text-anchor="end" fill="${INK}" data-role="sheet-number">A-04</text>`);
  out.push(`<text x="${r2(W - M - 14)}" y="${r2(by + 57)}" font-size="5.6" text-anchor="end" fill="#7a8087">${esc(`Parcel ${scene.identity.parcelId} · rev ${revision ?? scene.identity.planRevision} · ${title.date}`)}</text>`);
  const notes = designAssumptions().slice(0, 2).join('. ');
  out.push(`<text x="${tx}" y="${r2(H - M - 5)}" font-size="5.2" fill="#7a8087" data-role="profile-note">${esc(`${notes}.${omitted ? ` ${omitted} shorter street${omitted === 1 ? '' : 's'} in the app's Profile tab and CSV.` : ''} Assumed design from the parcel DEM, not a construction drawing.`)}</text>`);
  out.push('</svg>');
  return { svg: out.join('\n'), widthPt: W, heightPt: H, drawn: shown.length, omitted };
}
