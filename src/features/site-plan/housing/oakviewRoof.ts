import { METERS_PER_FOOT as FT } from '../../../engine/units';
import { Frame, Kit, mat, tone, type Mat } from '../ui/architecture/kit';
import { floorBase } from './drawings';
import type { HomeDesign, Volume } from './originalDesigns';

/** Two pitched wings share a lined box gutter. At the junction, neither roof extends through the other. */
export function drawOakviewRoof(kit: Kit, f: Frame, home: HomeDesign, roof: Mat, fascia: Mat, wallFor: (finish: Volume['finish']) => Mat) {
  const [left, right] = home.volumes;
  if (!left || !right) return;
  const joint = right.rect[0] * FT;
  const z = floorBase(home, 2) * FT;
  const start = left.rect[1] * FT;
  const end = (left.rect[1] + left.rect[3]) * FT;
  const lining = mat(68, 68, 64, 'metalwork');
  const point = (x: number,y: number,h: number) => f.p3(x,y,h);
  const angle = (a: number, b: number, y: number, A: number, B: number): number[][] =>
    [point(a,y,A),point(b,y,B),point(b,y,B-.145),point(a,y,A-.145)];
  for (const [i, v] of [left,right].entries()) {
    const [u,t,w,d] = v.rect;
    const a=u*FT,b=(u+w)*FT, y0=t*FT,y1=(t+d)*FT, m=(a+b)/2;
    const edge=home.exteriorDetail?.overhangFt?.[i] ?? 1;
    const over=edge*FT, pitch=v.pitch/12, x0=i===0?a-over:a, x1=i===0?b:b+over;
    const upper=(x:number) => z + pitch*Math.min(x-a,b-x);
    const span=(A:number,B:number,U:number,V:number,drop=0): number[][] => [
      point(A,U,upper(A)-drop),point(A,V,upper(A)-drop),point(B,V,upper(B)-drop),point(B,U,upper(B)-drop),
    ];
    // Leave the topmost ridge elevation unchanged. The cap replaces, rather than overlays, the shingle strip.
    const cut=.105, front=y0-over, rear=y1+over;
    kit.flat(span(x0,m-cut,front,rear),roof);
    kit.flat(span(m+cut,x1,front,rear),tone(roof,.94));
    kit.flat(span(m-cut,m,front,rear),tone(roof,.81));
    kit.flat(span(m,m+cut,front,rear),tone(roof,.81));
    for (const y of [front,rear]) {
      kit.flat(angle(x0,m,y,upper(x0),upper(m)),fascia);
      kit.flat(angle(m,x1,y,upper(m),upper(x1)),fascia);
    }
    const wall=wallFor(v.finish);
    for (const y of [y0,y1]) kit.flat([point(a,y,z),point(b,y,z),point(m,y,upper(m))],wall);
    const edgeX=i===0?x0:x1, faceX=i===0?a:b;
    // Close eave and rake undersides, leaving the shared drainage edge free of fascia.
    kit.flat(i===0?span(edgeX,faceX,y0,y1,.145):span(faceX,edgeX,y0,y1,.145),tone(fascia,.68));
    for (const [U,V] of [[front,y0],[y1,rear]] as const) {
      kit.flat(span(x0,m,U,V,.145),tone(fascia,.68));
      kit.flat(span(m,x1,U,V,.145),tone(fascia,.68));
    }
    const eave=upper(edgeX);
    kit.flat([point(edgeX,front,eave),point(edgeX,rear,eave),point(edgeX,rear,eave-.145),point(edgeX,front,eave-.145)],fascia);
    const wallSide=i===0?'left':'right';
    const faces=f.faces(x0,x1,y0,y1), gutter=faces[wallSide], house=f.faces(a,b,y0,y1)[wallSide];
    kit.box(gutter,0,gutter.len,0,.067,eave-.16,.078,lining);
    kit.downspout(house,i===0? .34 : house.len-.34,.10,eave-.16,lining);
  }

  // The roof fall terminates into an expressed continuous metal lining, not a second stacked eave.
  const pL=left.pitch/12,pR=right.pitch/12, valleyHalf=.16;
  const gutter=(x:number,y:number) => point(x,y,z+.009+Math.max((joint-x)*pL,(x-joint)*pR));
  for (const [a,b] of [[joint-valleyHalf,joint],[joint,joint+valleyHalf]])
    kit.flat([gutter(a!,start),gutter(a!,end),gutter(b!,end),gutter(b!,start)],lining);
}
