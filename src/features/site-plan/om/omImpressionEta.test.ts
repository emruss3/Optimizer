import { describe, expect, it } from 'vitest';
import { impressionEta } from './omImpressionEta';

describe('AI impression completion estimate', () => {
  it('forecasts three workers instead of adding every image end to end', () => {
    expect(impressionEta({ activeSince: [], successfulDurations: [], queued: 8 }, 0)).toBe('About 3 min 15 sec left');
    expect(impressionEta({ activeSince: [10_000, 10_000, 10_000], successfulDurations: [], queued: 5 }, 40_000)).toBe('About 2 min 45 sec left');
  });

  it('uses the run’s actual speed and the latest-finishing active worker', () => {
    const timing = { activeSince: [20_000, 52_000], successfulDurations: [45_000, 45_000, 90_000], queued: 0 };
    expect(impressionEta(timing, 65_000)).toBe('About 45 sec left');
    expect(impressionEta(timing, 83_000)).toBe('Finishing up…');
  });

  it('shows no ETA after all work has ended', () => {
    expect(impressionEta({ activeSince: [], successfulDurations: [20_000], queued: 0 }, 24_000)).toBeNull();
  });
});
