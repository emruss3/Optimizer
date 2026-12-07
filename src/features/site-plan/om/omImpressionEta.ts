/** The AI impression workers run concurrently. Forecast the last one to finish, not the sum of their durations. */
export const OM_IMPRESSION_WORKERS = 3;
const TYPICAL_MS = 65_000;
const STEP_MS = 15_000;

export interface ImpressionTiming {
  activeSince: readonly number[];
  successfulDurations: readonly number[];
  queued: number;
}

export function impressionEta(timing: ImpressionTiming, now: number): string | null {
  const { activeSince, queued } = timing;
  if (!activeSince.length && queued <= 0) return null;
  const samples = [...timing.successfulDurations].sort((a, b) => a - b);
  const mid = Math.floor(samples.length / 2);
  const median = samples.length ? (samples[mid]! + samples[Math.floor((samples.length - 1) / 2)]!) / 2 : TYPICAL_MS;
  const typical = Math.max(STEP_MS, samples.length === 1 ? (median + TYPICAL_MS) / 2 : median);
  const active = activeSince.map(start => Math.max(0, typical - Math.max(0, now - start)));
  if (queued <= 0 && Math.max(...active) < STEP_MS) return 'Finishing up…';

  // Active workers keep their current view. Assign queued views to each next available worker.
  const lanes = active.map(left => Math.max(STEP_MS, left));
  while (lanes.length < OM_IMPRESSION_WORKERS) lanes.push(0);
  for (let i = 0; i < queued; i++) {
    const next = lanes.indexOf(Math.min(...lanes));
    lanes[next] = lanes[next]! + typical;
  }
  const seconds = Math.ceil(Math.max(...lanes) / STEP_MS) * STEP_MS / 1_000;
  const min = Math.floor(seconds / 60), sec = seconds % 60;
  return `About ${[min ? `${min} min` : '', sec ? `${sec} sec` : ''].filter(Boolean).join(' ')} left`;
}
