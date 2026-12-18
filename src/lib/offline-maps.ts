import type { Coordinate } from './maps';

// Explicit, user-started map downloads stored in IndexedDB. Nothing is saved implicitly while browsing.
export const OFFLINE_SCHEME = 'iraqoffline';
export const STYLE_URL = 'https://tiles.openfreemap.org/styles/dark';
const TILEJSON_URL = 'https://tiles.openfreemap.org/planet';
const DB_NAME = 'iraq-maps-offline';
const GLYPH_RANGES = ['0-255', '256-511', '1536-1791', '1792-2047', '8192-8447', '64256-64511', '64512-64767', '64768-65023', '65024-65279'];
export const MAX_DETAIL_ZOOM = 14;
export const IRAQ_OVERVIEW_MAX_ZOOM = 10;
export const MAX_VIEW_TILES = 2500;

export type Bounds = [west: number, south: number, east: number, north: number];
export type Region = { id: string; name: string; detail: string; bounds: Bounds; minZoom: number; maxZoom: number };
export type SavedRegion = Region & { tiles: number; bytes: number; savedAt: number };
export type Tile = { z: number; x: number; y: number };
type StyleJson = { sources: Record<string, { type: string; url?: string; tiles?: string[]; minzoom?: number; maxzoom?: number; attribution?: string; tileSize?: number }>; glyphs: string; sprite: string; layers: { layout?: Record<string, unknown> }[] };
type TileJson = { tiles: string[]; minzoom?: number; maxzoom?: number; attribution?: string };

const around = (center: Coordinate, lng: number, lat: number): Bounds => [center[0] - lng, center[1] - lat, center[0] + lng, center[1] + lat];
const city = (id: string, name: string, center: Coordinate, large = false): Region => ({ id, name, detail: 'شوارع وأزقة ومبانٍ', bounds: large ? around(center, 0.22, 0.18) : around(center, 0.13, 0.11), minZoom: 0, maxZoom: MAX_DETAIL_ZOOM });
export const IRAQ_OVERVIEW: Region = { id: 'iraq-overview', name: 'العراق كاملاً', detail: 'المدن والطرق الرئيسية بين المحافظات', bounds: [38.7, 29, 48.7, 37.5], minZoom: 0, maxZoom: IRAQ_OVERVIEW_MAX_ZOOM };
export const CITY_REGIONS: Region[] = [
  city('baghdad', 'بغداد', [44.385, 33.325], true), city('basra', 'البصرة', [47.78, 30.51]), city('mosul', 'الموصل', [43.13, 36.34]), city('erbil', 'أربيل', [44.009, 36.191]),
  city('najaf', 'النجف', [44.33, 32.0]), city('karbala', 'كربلاء', [44.024, 32.616]), city('sulaymaniyah', 'السليمانية', [45.435, 35.561]), city('kirkuk', 'كركوك', [44.392, 35.468]),
  city('duhok', 'دهوك', [42.999, 36.867]), city('ramadi', 'الرمادي', [43.3, 33.42]), city('baqubah', 'بعقوبة', [44.65, 33.75]), city('tikrit', 'تكريت', [43.68, 34.6]),
  city('hillah', 'الحلة', [44.43, 32.48]), city('kut', 'الكوت', [45.82, 32.51]), city('diwaniyah', 'الديوانية', [44.92, 31.99]), city('samawah', 'السماوة', [45.28, 31.31]),
  city('nasiriyah', 'الناصرية', [46.26, 31.05]), city('amarah', 'العمارة', [47.14, 31.84]),
];

export function tileAt(lng: number, lat: number, z: number): Tile {
  const size = 2 ** z;
  const clamp = (n: number) => Math.max(0, Math.min(size - 1, n));
  const radians = Math.max(-85.0511, Math.min(85.0511, lat)) * Math.PI / 180;
  return { z, x: clamp(Math.floor((lng + 180) / 360 * size)), y: clamp(Math.floor((1 - Math.log(Math.tan(radians) + 1 / Math.cos(radians)) / Math.PI) / 2 * size)) };
}
export function tilesForRegion(region: Pick<Region, 'bounds' | 'minZoom' | 'maxZoom'>): Tile[] {
  const tiles: Tile[] = [];
  for (let z = region.minZoom; z <= region.maxZoom; z++) {
    const a = tileAt(region.bounds[0], region.bounds[3], z), b = tileAt(region.bounds[2], region.bounds[1], z);
    for (let x = a.x; x <= b.x; x++) for (let y = a.y; y <= b.y; y++) tiles.push({ z, x, y });
  }
  return tiles;
}
export function viewRegion(bounds: Bounds): Region | null {
  const region: Region = { id: `view-${bounds.map(n => n.toFixed(3)).join('_')}`, name: 'المنطقة المعروضة', detail: `${((bounds[1] + bounds[3]) / 2).toFixed(3)}، ${((bounds[0] + bounds[2]) / 2).toFixed(3)}`, bounds, minZoom: 0, maxZoom: MAX_DETAIL_ZOOM };
  return tilesForRegion(region).length > MAX_VIEW_TILES ? null : region;
}
// Tile addresses carry a data-release folder; stored tiles are keyed without it so a newer release still finds them.
export function storageKey(url: string) {
  let clean = url;
  try { clean = decodeURIComponent(url); } catch { /* keep raw */ }
  const tile = clean.match(/\/(\d+)\/(\d+)\/(\d+)\.(pbf|png)$/);
  return tile ? `${tile[4] === 'pbf' ? 't' : 'r'}/${tile[1]}/${tile[2]}/${tile[3]}` : clean;
}
export function formatBytes(bytes: number) { return bytes < 1048576 ? `${Math.max(1, Math.round(bytes / 1024))} ك.ب` : `${(bytes / 1048576).toFixed(1)} م.ب`; }

let dbPromise: Promise<IDBDatabase> | null = null;
function db() {
  dbPromise ??= new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 1);
    request.onupgradeneeded = () => { request.result.createObjectStore('files'); request.result.createObjectStore('regions', { keyPath: 'id' }); };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => { dbPromise = null; reject(request.error ?? new Error('storage')); };
  });
  return dbPromise;
}
async function run<T>(store: 'files' | 'regions', mode: IDBTransactionMode, action: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const database = await db();
  return new Promise<T>((resolve, reject) => { const request = action(database.transaction(store, mode).objectStore(store)); request.onsuccess = () => resolve(request.result); request.onerror = () => reject(request.error ?? new Error('storage')); });
}
const readFile = (key: string) => run<ArrayBuffer | undefined>('files', 'readonly', s => s.get(key));
const writeFile = (key: string, data: ArrayBuffer) => run('files', 'readwrite', s => s.put(data, key));
export const listRegions = () => run<SavedRegion[]>('regions', 'readonly', s => s.getAll());

async function cachedJson<T>(url: string): Promise<T> {
  if (typeof navigator === 'undefined' || navigator.onLine !== false) {
    try {
      const response = await fetch(url, { signal: AbortSignal.timeout(8000) });
      if (response.ok) { const data = await response.arrayBuffer(); void writeFile(url, data).catch(() => undefined); return JSON.parse(new TextDecoder().decode(data)) as T; }
    } catch { /* fall back to the stored copy */ }
  }
  const stored = await readFile(url).catch(() => undefined);
  if (!stored) throw new Error('no-offline-map');
  return JSON.parse(new TextDecoder().decode(stored)) as T;
}
const viaStore = (url: string) => `${OFFLINE_SCHEME}://${url}`;
/** Map style whose tiles, labels and icons are answered from downloaded files first, then the network. */
export async function loadMapStyle() {
  const [style, tileJson] = await Promise.all([cachedJson<StyleJson>(STYLE_URL), cachedJson<TileJson>(TILEJSON_URL)]);
  for (const [id, source] of Object.entries(style.sources)) {
    if (source.type === 'vector') style.sources[id] = { type: 'vector', tiles: tileJson.tiles.map(viaStore), minzoom: tileJson.minzoom ?? 0, maxzoom: tileJson.maxzoom ?? MAX_DETAIL_ZOOM, ...(tileJson.attribution ? { attribution: tileJson.attribution } : {}) };
    else if (source.tiles) source.tiles = source.tiles.map(viaStore);
  }
  style.glyphs = viaStore(style.glyphs); style.sprite = viaStore(style.sprite);
  return style;
}
export async function offlineProtocol(request: { url: string; type?: string }, abort: AbortController) {
  const url = request.url.slice(OFFLINE_SCHEME.length + 3);
  let data = await readFile(storageKey(url)).catch(() => undefined);
  if (!data) {
    const response = await fetch(url, { signal: abort.signal });
    if (!response.ok) throw new Error(`map file ${response.status}`);
    data = await response.arrayBuffer();
  }
  return { data: request.type === 'json' ? JSON.parse(new TextDecoder().decode(data)) as object : data };
}
const fill = (template: string, tile: Tile) => template.replace('{z}', String(tile.z)).replace('{x}', String(tile.x)).replace('{y}', String(tile.y));
export async function downloadRegion(region: Region, onProgress: (done: number, total: number) => void, signal: AbortSignal): Promise<SavedRegion> {
  const [style, tileJson] = await Promise.all([cachedJson<StyleJson>(STYLE_URL), cachedJson<TileJson>(TILEJSON_URL)]);
  const vector = tileJson.tiles[0];
  if (!vector) throw new Error('no-source');
  const tiles = tilesForRegion(region);
  const urls = tiles.map(tile => fill(vector, tile));
  for (const source of Object.values(style.sources)) {
    const template = source.type === 'raster' ? source.tiles?.[0] : undefined;
    if (template) for (const tile of tiles) if (tile.z <= (source.maxzoom ?? 6)) urls.push(fill(template, tile));
  }
  const fonts = new Set<string>();
  for (const layer of style.layers) { const stack = layer.layout?.['text-font']; if (Array.isArray(stack)) fonts.add(stack.join(',')); }
  for (const font of fonts) for (const range of GLYPH_RANGES) urls.push(style.glyphs.replace('{fontstack}', font).replace('{range}', range));
  for (const suffix of ['.json', '.png', '@2x.json', '@2x.png']) urls.push(style.sprite + suffix);
  let done = 0, bytes = 0, failed = 0, next = 0;
  const worker = async () => {
    while (next < urls.length) {
      const url = urls[next++];
      if (!url) continue;
      if (signal.aborted) throw new DOMException('cancelled', 'AbortError');
      let saved = false;
      for (let attempt = 0; attempt < 2 && !saved; attempt++) {
        try {
          const response = await fetch(url, { signal });
          if (response.status === 404 || response.status === 204) { saved = true; break; }
          if (!response.ok) continue;
          const data = await response.arrayBuffer();
          await writeFile(storageKey(url), data); bytes += data.byteLength; saved = true;
        } catch (error) { if (signal.aborted) throw error; }
      }
      if (!saved) failed++;
      onProgress(++done, urls.length);
    }
  };
  await Promise.all(Array.from({ length: 8 }, worker));
  if (failed > urls.length * 0.02) throw new Error('incomplete');
  const saved: SavedRegion = { ...region, tiles: tiles.length, bytes, savedAt: Date.now() };
  await run('regions', 'readwrite', s => s.put(saved));
  void navigator.storage?.persist?.().catch(() => false);
  return saved;
}
export async function deleteRegion(id: string) {
  const regions = await listRegions();
  const target = regions.find(region => region.id === id);
  if (!target) return;
  const keep = new Set(regions.filter(region => region.id !== id).flatMap(region => tilesForRegion(region).map(tile => `${tile.z}/${tile.x}/${tile.y}`)));
  const database = await db();
  await new Promise<void>((resolve, reject) => {
    const transaction = database.transaction(['files', 'regions'], 'readwrite');
    const files = transaction.objectStore('files');
    for (const tile of tilesForRegion(target)) { const key = `${tile.z}/${tile.x}/${tile.y}`; if (!keep.has(key)) { files.delete(`t/${key}`); files.delete(`r/${key}`); } }
    transaction.objectStore('regions').delete(id);
    transaction.oncomplete = () => resolve(); transaction.onerror = () => reject(transaction.error ?? new Error('storage'));
  });
}
