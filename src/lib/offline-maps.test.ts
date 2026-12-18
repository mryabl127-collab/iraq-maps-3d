import { describe, expect, it } from 'vitest';
import { CITY_REGIONS, IRAQ_OVERVIEW, MAX_VIEW_TILES, storageKey, tileAt, tilesForRegion, viewRegion } from './offline-maps';

describe('offline map downloads', () => {
  it('addresses the Baghdad street tile from real coordinates', () => {
    expect(tileAt(44.385, 33.325, 14)).toEqual({ z: 14, x: 10212, y: 6581 });
    expect(tileAt(44.385, 33.325, 0)).toEqual({ z: 0, x: 0, y: 0 });
  });
  it('offers every one of the 18 governorate capitals down to street level', () => {
    expect(CITY_REGIONS).toHaveLength(18);
    expect(CITY_REGIONS.every(region => region.maxZoom === 14 && region.minZoom === 0)).toBe(true);
  });
  it('keeps the whole-Iraq pack to main roads (zoom 10) so it stays a modest download', () => {
    expect(IRAQ_OVERVIEW.maxZoom).toBe(10);
    expect(tilesForRegion(IRAQ_OVERVIEW).length).toBeLessThan(2000);
  });
  it('refuses a custom area larger than 2500 map pieces and accepts a neighbourhood', () => {
    expect(MAX_VIEW_TILES).toBe(2500);
    expect(viewRegion([38.7, 29, 48.7, 37.5])).toBeNull();
    expect(viewRegion([44.36, 33.3, 44.41, 33.34])?.maxZoom).toBe(14);
  });
  it('finds a stored tile again after the map provider publishes a new data release', () => {
    expect(storageKey('https://tiles.openfreemap.org/planet/20261214_190122_pt/14/10212/6581.pbf')).toBe('t/14/10212/6581');
    expect(storageKey('https://tiles.openfreemap.org/planet/20270101_000000_pt/14/10212/6581.pbf')).toBe('t/14/10212/6581');
    expect(storageKey('https://tiles.openfreemap.org/fonts/Noto%20Sans%20Regular/0-255.pbf')).toBe('https://tiles.openfreemap.org/fonts/Noto Sans Regular/0-255.pbf');
  });
});
