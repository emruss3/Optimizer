/**
 * A loading ring with a percentage, shown inside the box that is loading (owner, 2026-12-01: "When the project is
 * thinking, we should see a loading circle %, in the box that's loading").
 *
 * The engines and the proforma do not report their progress, so the percentage is an estimate: the time elapsed
 * against how long that task usually takes, on a curve that slows as it nears the end and holds below 100 % until
 * the work is actually done. The ring says so in its title.
 */
import React, { useEffect, useState } from 'react';

/** The estimated share done after `elapsedMs` of a task that usually takes `typicalMs`: 0–95, never 100 while running. */
export function estimatedPercent(elapsedMs: number, typicalMs: number): number {
  if (!(elapsedMs > 0) || !(typicalMs > 0)) return 0;
  // 63 % at the typical time, 86 % at twice it, held at 95 % after that
  return Math.min(95, Math.round(100 * (1 - Math.exp(-elapsedMs / typicalMs))));
}

export const ProgressRing: React.FC<{
  /** what is being done, e.g. "Drawing the plan" */
  label: string;
  /** how long this task usually takes, ms */
  typicalMs: number;
  size?: number;
  /** restart the count when this changes (a new request) */
  runKey?: string | number;
  className?: string;
  testid?: string;
}> = ({ label, typicalMs, size = 56, runKey, className = '', testid = 'progress-ring' }) => {
  const [start, setStart] = useState(() => Date.now());
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => { const t = Date.now(); setStart(t); setNow(t); }, [runKey]);
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 200);
    return () => window.clearInterval(id);
  }, []);
  const pct = estimatedPercent(now - start, typicalMs);
  const stroke = Math.max(3, Math.round(size / 12));
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  return (
    <div className={`flex flex-col items-center justify-center gap-2 ${className}`} role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct}
      title={`${label}: about ${pct}% (estimated from how long this usually takes)`} data-testid={testid} data-percent={pct}>
      <div className="relative" style={{ width: size, height: size }}>
        <svg width={size} height={size} className="-rotate-90" aria-hidden>
          <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="#dbeafe" strokeWidth={stroke} />
          <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="#2563eb" strokeWidth={stroke} strokeLinecap="round"
            strokeDasharray={c} strokeDashoffset={c * (1 - pct / 100)} style={{ transition: 'stroke-dashoffset 200ms linear' }} />
        </svg>
        <span className="absolute inset-0 flex items-center justify-center font-semibold tabular-nums text-blue-700" style={{ fontSize: Math.max(10, Math.round(size / 4.2)) }}>{pct}%</span>
      </div>
      <span className="text-center text-sm text-gray-700">{label}…</span>
    </div>
  );
};

export default ProgressRing;
