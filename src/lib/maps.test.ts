import { afterEach, describe, expect, it, vi } from 'vitest';
import { accuracyLabel, shouldAcceptFix, calculateTrip, distanceToRoute, filterPlaces, formatDistance, formatDuration, isInIraqBounds, CITIES } from './maps';

afterEach(() => vi.unstubAllGlobals());
describe('Iraqi map data', () => {
  it('finds Baghdad despite Arabic alef differences', () => {
    expect(filterPlaces(CITIES, 'بغداد').map(place => place.id)).toEqual(['baghdad']);
    expect(filterPlaces(CITIES, 'اربيل').map(place => place.id)).toEqual(['erbil']);
  });
  it('includes Iraqi cities but excludes coordinates outside the Iraqi map envelope', () => {
    expect(isInIraqBounds([44.385, 33.325])).toBe(true);
    expect(isInIraqBounds([2.3522, 48.8566])).toBe(false);
    expect(isInIraqBounds([55.27, 25.2])).toBe(false);
  });
});
describe('real road routing', () => {
  const response = { code: 'Ok', routes: [{ distance: 4800, duration: 720, geometry: { coordinates: [[44.36, 33.31], [44.38, 33.32]] }, legs: [{ steps: [{ distance: 300, name: 'شارع', maneuver: { type: 'turn', modifier: 'right', location: [44.37, 33.315] } }] }] }] };
  it('uses the dedicated car engine and preserves its road distance and time', async () => {
    const fetcher = vi.fn().mockResolvedValue({ ok: true, json: async () => response });
    vi.stubGlobal('fetch', fetcher);
    const trip = await calculateTrip([44.36, 33.31], [44.38, 33.32], 'car', new AbortController().signal);
    expect(fetcher.mock.calls[0]?.[0]).toContain('/routed-car/route/v1/driving/');
    expect(trip.distance).toBe(4800); expect(trip.duration).toBe(720);
    expect(trip.steps[0]?.modifier).toBe('right');
  });
  it('uses a separate walking engine rather than relabeling a car route', async () => {
    const fetcher = vi.fn().mockResolvedValue({ ok: true, json: async () => response });
    vi.stubGlobal('fetch', fetcher);
    await calculateTrip([44.36, 33.31], [44.38, 33.32], 'foot', new AbortController().signal);
    expect(fetcher.mock.calls[0]?.[0]).toContain('/routed-foot/route/v1/driving/');
  });
  it('never creates a fake route if the engine cannot find one', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, json: async () => ({ code: 'NoRoute', routes: [] }) }));
    await expect(calculateTrip([44.36, 33.31], [44.38, 33.32], 'foot', new AbortController().signal)).rejects.toThrow('لا يوجد مسار');
  });
  it('measures deviation from route segments, not just route vertices', () => {
    expect(distanceToRoute([44.37, 33.31], [[44.36, 33.31], [44.38, 33.31]])).toBeCloseTo(0);
    expect(distanceToRoute([44.37, 33.32], [[44.36, 33.31], [44.38, 33.31]])).toBeGreaterThan(1000);
  });
  it('formats metric road distances and times', () => {
    expect(formatDistance(4800)).toBe('4.8 كم'); expect(formatDistance(300)).toBe('300 م');
    expect(formatDuration(720)).toBe('12 دقيقة');
  });
});
describe('device location', () => {
  const sharp = { coordinates: [44.385, 33.325] as [number, number], accuracy: 10, heading: null, timestamp: 1000 };
  it('keeps a sharp GPS fix when a rough network position arrives seconds later', () => {
    expect(shouldAcceptFix(sharp, { ...sharp, accuracy: 3000, timestamp: 3000 })).toBe(false);
    expect(shouldAcceptFix(sharp, { ...sharp, accuracy: 15, timestamp: 3000 })).toBe(true);
  });
  it('accepts a rougher position once the sharp fix is more than 20 seconds old', () => {
    expect(shouldAcceptFix(sharp, { ...sharp, accuracy: 3000, timestamp: 22000 })).toBe(true);
    expect(shouldAcceptFix(null, { ...sharp, accuracy: 3000 })).toBe(true);
  });
  it('tells the person when the position is from the network rather than GPS', () => {
    expect(accuracyLabel(8)).toContain('GPS');
    expect(accuracyLabel(5000)).toContain('ليس GPS');
  });
});
