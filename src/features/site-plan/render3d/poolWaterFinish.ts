const TAU = 2 * Math.PI;

/** A quiet, seamless suggestion of refracted light and crossed ripples.
 * Both channels are sampled in metres by the renderer, with no extra mesh,
 * transmission buffer, or per-frame update. This is an illustrative finish. */
export function poolWaterTexel(u: number, v: number): { color: number; height: number } {
  const x = u * TAU, y = v * TAU;
  const a = 7 * x + 3 * y + 2.15 * Math.sin(2 * y - x) + 0.71 * Math.sin(3 * x + y);
  const b = -3 * x + 9 * y + 1.93 * Math.sin(2 * x + y) + 0.61 * Math.sin(2 * y - x);
  const c = 11 * x - 8 * y + 1.44 * Math.sin(2 * x - 3 * y);
  const ridge = (phase: number) => (1 - Math.abs(Math.sin(phase))) ** 5;
  const interruption = (phase: number) => 0.24 + 0.76 * ((1 + Math.sin(phase)) / 2) ** 1.45;
  const branching = Math.max(
    ridge(a) * interruption(2 * x + 3 * y + Math.sin(y - x)),
    0.77 * ridge(b) * interruption(3 * x - 2 * y + Math.sin(2 * x)),
    0.32 * ridge(c),
  );
  // Low contrast across the basin with sparse highlights, not an opaque
  // repeating white grid. The finer ripple is reserved for the bump channel.
  const color = 210 + 28 * branching + 5 * Math.sin(x + y) + 4 * Math.sin(2 * x - y);
  const height = 127 + 28 * Math.sin(a) + 20 * Math.sin(b) + 9 * Math.sin(c);
  return { color, height };
}
