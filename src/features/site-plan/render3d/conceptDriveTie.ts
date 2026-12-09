type Point = [number, number];
export type ConceptDriveTie = { from: Point; to: Point; ring: Point[] };
export type ConceptDriveResult = { maxGradePct: number; courtLoweredFt: number; profile: Array<{ stationM: number; at: Point; existingM: number; finishedM: number }> };

export function fitConceptDriveTie(
  tie: ConceptDriveTie, existing: (x: number, y: number) => number,
  court: (x: number, y: number) => number, maxGrade = .12,
) {
  const dx=tie.to[0]-tie.from[0],dy=tie.to[1]-tie.from[1],run=Math.hypot(dx,dy);
  if(run<10||run>110||!Number.isFinite(run))return null;
  const n:Point=[dx/run,dy/run], lat:Point=[-n[1],n[0]];
  const at=(s:number,t=0):Point=>[tie.from[0]+n[0]*s+lat[0]*t,tie.from[1]+n[1]*s+lat[1]*t];
  const start=existing(...tie.from);
  if(!Number.isFinite(start))return null;
  const initSlope=.018;
  const endSlope=(court(...at(run+1))-court(...at(run-1)))/2;
  const cross=(court(...at(run,1))-court(...at(run,-1)))/2;
  const nSteps=Math.ceil(run/.25);
  for(let shift=0;shift>=-2.001;shift-=.025){
    const end=court(...tie.to)+shift;
    const head=Math.min(3,run*.12), tail=Math.min(6,run*.15), foot=run-tail;
    const mid=(end-start-(head*initSlope+tail*endSlope)/2)/(run-(head+tail)/2);
    const headZ=start+(initSlope+mid)*head/2;
    const footZ=headZ+mid*(foot-head);
    const curve=(s:number)=>{
      if(s<=0)return start+s*initSlope;
      if(s<=head)return start+s*initSlope+((mid-initSlope)*s*s)/(2*head);
      if(s<foot)return headZ+(s-head)*mid;
      const q=Math.min(tail,s-foot);
      return footZ+q*mid+(endSlope-mid)*q*q/(2*tail);
    };
    let observed=0;
    for(let i=0;i<nSteps;i++)observed=Math.max(observed,Math.abs(curve((i+1)*run/nSteps)-curve(i*run/nSteps))/(run/nSteps));
    if(observed>maxGrade-.003)continue;
    const height=(x:number,y:number)=>{
      const dX=x-tie.from[0],dY=y-tie.from[1],s=dX*n[0]+dY*n[1],b=dX*lat[0]+dY*lat[1];
      return s>=run?court(x,y)+shift:curve(s)+cross*b;
    };
    const profile=Array.from({length:49},(_,i)=>{const stationM=i*run/48,point=at(stationM);return {stationM,at:point,existingM:existing(...point),finishedM:height(...point)};});
    const receipt:ConceptDriveResult={maxGradePct:observed*100,courtLoweredFt:-shift/.3048,profile};
    return {height,court:(x:number,y:number)=>court(x,y)+shift,receipt};
  }
  return null;
}
