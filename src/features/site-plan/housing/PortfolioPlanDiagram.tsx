import type { Box, StudyFloor, StudyOpening } from './portfolioFloorPlans';

const PAPER = '#fffdf7';
const WALL = '#273632';
const COLORS = {
  day: '#fbf0d9', sleep: '#e9ece0', service: '#e8e9ed', circulation: '#faf7ef', stair: '#dbe7e4', garage: '#e5e4df',
};
type Segment = { horizontal: boolean; fixed: number; lo: number; hi: number };
const near = (a: number, b: number) => Math.abs(a - b) < .011;

/** Only common edges longer than a nominal door can receive an opening. */
export function sharedEdge(a: Box, b: Box): Segment | null {
  const [x, y, X, Y] = a;
  const [u, v, U, V] = b;
  const h = near(Y, v) || near(y, V);
  if (h && Math.min(X, U) - Math.max(x, u) > 3.25) {
    return { horizontal: true, fixed: near(Y, v) ? Y : y, lo: Math.max(x, u), hi: Math.min(X, U) };
  }
  const vert = near(X, u) || near(x, U);
  if (vert && Math.min(Y, V) - Math.max(y, v) > 3.25) {
    return { horizontal: false, fixed: near(X, u) ? X : x, lo: Math.max(y, v), hi: Math.min(Y, V) };
  }
  return null;
}

function opening(edge: Segment, width: number, swing: boolean, before: boolean) {
  const w = Math.min(width, edge.hi - edge.lo - .26);
  const a = (edge.hi + edge.lo - w) / 2;
  const b = a + w;
  const p = (u: number, v: number): [number, number] => edge.horizontal ? [u,v] : [v,u];
  const [x,y] = p(a,edge.fixed);
  const [X,Y] = p(b,edge.fixed);
  const [tipX,tipY] = p(a,edge.fixed + (before ? -w : w));
  const turn = edge.horizontal ? (before ? 0 : 1) : (before ? 1 : 0);
  return <>
    <line x1={x} y1={y} x2={X} y2={Y} stroke={PAPER} strokeWidth=".55" />
    {swing && <>
      <line x1={x} y1={y} x2={tipX} y2={tipY} stroke="#3d625a" strokeWidth=".12" />
      <path d={`M ${X},${Y} A ${w},${w} 0 0,${turn} ${tipX},${tipY}`} fill="none" stroke="#65877e" strokeWidth=".095" />
    </>}
  </>;
}

function modelOpening(c: StudyOpening) {
  const { x1, x2, y } = c;
  const side = c.axis === 'y';
  if (c.kind === 'entry') {
    return opening({ horizontal: !side, fixed: y, lo: x1 - .13, hi: x2 + .13 }, x2-x1, true, c.rear === true);
  }
  return <g transform={side ? 'matrix(0 1 1 0 0 0)' : undefined}>
    <line x1={x1} y1={y} x2={x2} y2={y} stroke={PAPER} strokeWidth=".55" />
    {c.kind === 'window'
      ? <g stroke="#4b878e" strokeWidth=".11">
        <line x1={x1} y1={y - .10} x2={x2} y2={y - .10} />
        <line x1={x1} y1={y + .10} x2={x2} y2={y + .10} />
      </g>
      : <line x1={x1} y1={y} x2={x2} y2={y} stroke={c.kind === 'proposed' ? '#aa5c2c' : '#65706c'}
        strokeWidth=".22" strokeDasharray={c.kind === 'proposed' ? '.47 .24' : undefined} />}
  </g>;
}

const feet = (v: number) => {
  const inches = Math.round(v * 12);
  return `${Math.floor(inches/12)}′ ${inches%12}″`;
};
export default function PortfolioPlanDiagram({ name, floor }: { name: string; floor: StudyFloor }) {
  const outline = [...floor.shell, ...(floor.porch ?? [])];
  const x = Math.min(...outline.map(b => b[0])), y = Math.min(...outline.map(b => b[1]));
  const X = Math.max(...outline.map(b => b[2])), Y = Math.max(...outline.map(b => b[3]));
  const builtWidth = Math.max(...floor.shell.map(b => b[2])) - Math.min(...floor.shell.map(b => b[0]));
  const roomMap = new Map(floor.rooms.map(r => [r[0], r]));
  const fillRect = ([a,b,A,B]: Box, fill: string, stroke: string, w: number) =>
    <rect x={a} y={b} width={A-a} height={B-b} fill={fill} stroke={stroke} strokeWidth={w} />;
  const labelSize = (w: number, title: string) => Math.min(1.13, Math.max(.65, (w-.42)/(title.length*.57)));
  return (
    <svg role="img" aria-label={`${name}, ${floor.label}, schematic layout`}
      viewBox={`${x-3} ${y-5} ${X-x+6} ${Y-y+8}`} xmlns="http://www.w3.org/2000/svg">
      <rect x={x-3} y={y-5} width={X-x+6} height={Y-y+8} fill={PAPER} />
      <text x={(x+X)/2} y={y-2.7} textAnchor="middle" fontSize="1.05" letterSpacing=".28" fill="#41584f">STREET FRONT</text>
      {floor.porch?.map((p, i) => <g key={i}>{fillRect(p,'#eaddc6','#958563',.17)}</g>)}
      {floor.shell.map((b,i) => <g key={i}>{fillRect(b,WALL,WALL,.15)}</g>)}
      {floor.rooms.map(([n,b,k]) => <g key={n}>{fillRect(b,COLORS[k],WALL,.26)}</g>)}
      {floor.rooms.filter(v => v[2]==='stair').map(([n,[a,b,A,B]]) => {
        const side=(a+A)/2;
        return <g key={n} stroke="#51796d" strokeWidth=".1" fill="none">
          {Array.from({length:14},(_,i) => {
            const v=b+.75+(B-b-1.5)*i/13;
            return <line key={i} x1={a+.27} x2={A-.27} y1={v} y2={v} />;
          })}
          <line x1={side} x2={side} y1={b+.95} y2={B-.95} strokeWidth=".13" />
          <path d={`M ${side-.45},${b+1.72} L ${side},${b+.95} L ${side+.45},${b+1.72}`} />
        </g>;
      })}
      {floor.links.map(([a,b]) => {
        const from=roomMap.get(a), to=roomMap.get(b);
        if (!from || !to) return null;
        const edge=sharedEdge(from[1],to[1]);
        if (!edge) return null;
        const target=to[1];
        const before=near(edge.fixed,edge.horizontal ? target[3] : target[2]);
        const swing=['sleep','service','garage'].includes(to[2]) || ['sleep','service','garage'].includes(from[2]);
        return <g key={`${a}/${b}`}>{opening(edge,swing ? 3 : 4.25,swing,before)}</g>;
      })}
      {floor.openings.map((c,i) => <g key={i}>{modelOpening(c)}</g>)}
      {floor.rooms.map(([n,[a,b,A,B],k]) => {
        const w=A-a, h=B-b, font=labelSize(w,n), cy=(b+B)/2;
        const dims=k!=='stair' && k!=='circulation' && h>5 && w>6;
        return <g key={n} textAnchor="middle" fontFamily="system-ui, sans-serif" fill={WALL}>
          <text x={(a+A)/2} y={cy-(dims ? .30 : -.20)} fontSize={font} fontWeight="600"
            stroke={COLORS[k]} strokeWidth=".16" paintOrder="stroke">{n}</text>
          {dims && <text x={(a+A)/2} y={cy+.97} fontSize={Math.min(.8,w*.106)} opacity=".83">{feet(w)} × {feet(h)}</text>}
        </g>;
      })}
      <text x={x} y={Y+1.88} fontSize=".77" fill="#435b52">ENVELOPE WIDTH {feet(builtWidth)} · DIAGRAM DIMENSIONS</text>
    </svg>
  );
}
