export type Coordinate = [number, number];
export type Place = { id: string; name: string; subtitle: string; coordinates: Coordinate; category: string };
export type TravelMode = 'car' | 'foot';
export type RouteStep = { distance: number; name: string; type: string; modifier: string; location: Coordinate };
export type Trip = { distance: number; duration: number; coordinates: Coordinate[]; steps: RouteStep[] };
export type Position = { coordinates: Coordinate; accuracy: number; heading: number | null; timestamp: number };
export const IRAQ_BOUNDS: [Coordinate, Coordinate] = [[38.7, 29], [48.7, 37.5]];
export const BAGHDAD: Coordinate = [44.385, 33.325];
export const CITIES: Place[] = [
  { id: 'baghdad', name: 'بغداد', subtitle: 'بغداد · قلب العراق', coordinates: BAGHDAD, category: 'city' },
  { id: 'karbala', name: 'كربلاء', subtitle: 'محافظة كربلاء', coordinates: [44.024, 32.616], category: 'city' },
  { id: 'mosul', name: 'الموصل', subtitle: 'محافظة نينوى', coordinates: [43.13, 36.34], category: 'city' },
  { id: 'basra', name: 'البصرة', subtitle: 'محافظة البصرة', coordinates: [47.78, 30.51], category: 'city' },
  { id: 'erbil', name: 'أربيل', subtitle: 'محافظة أربيل', coordinates: [44.009, 36.191], category: 'city' },
  { id: 'najaf', name: 'النجف', subtitle: 'محافظة النجف', coordinates: [44.33, 32.0], category: 'city' },
];
export function isInIraqBounds(coordinates: Coordinate) {
  return coordinates[0] >= IRAQ_BOUNDS[0][0] && coordinates[0] <= IRAQ_BOUNDS[1][0] && coordinates[1] >= IRAQ_BOUNDS[0][1] && coordinates[1] <= IRAQ_BOUNDS[1][1];
}
export function normalizeArabic(value: string) {
  return value.toLowerCase().replace(/[أإآ]/g, 'ا').replace(/ى/g, 'ي').replace(/ة/g, 'ه').replace(/[\u064B-\u065F]/g, '').trim();
}
export function filterPlaces(places: Place[], query: string) {
  const normalized = normalizeArabic(query);
  return places.filter(place => normalizeArabic(`${place.name} ${place.subtitle}`).includes(normalized));
}
export function formatDistance(meters: number) {
  return meters < 1000 ? `${Math.round(meters)} م` : `${(meters / 1000).toFixed(1)} كم`;
}
export function formatDuration(seconds: number) {
  const minutes = Math.max(1, Math.ceil(seconds / 60));
  return minutes < 60 ? `${minutes} دقيقة` : `${Math.floor(minutes / 60)} س ${minutes % 60} د`;
}
export function stepInstruction(step: RouteStep) {
  const modifier: Record<string, string> = { right: 'يميناً', left: 'يساراً', 'slight right': 'قليلاً يميناً', 'slight left': 'قليلاً يساراً', 'sharp right': 'بحدة يميناً', 'sharp left': 'بحدة يساراً', straight: 'مباشرة', uturn: 'للخلف' };
  if (step.type === 'arrive') return 'وصلت إلى وجهتك';
  const action = step.type === 'depart' ? 'ابدأ السير' : step.type.includes('roundabout') || step.type === 'rotary' ? 'ادخل الدوار' : step.type === 'turn' ? `انعطف ${modifier[step.modifier] ?? ''}` : `استمر ${modifier[step.modifier] ?? 'مباشرة'}`;
  return `${action}${step.name ? ` · ${step.name}` : ''}`;
}
export async function searchIraq(query: string, signal: AbortSignal): Promise<Place[]> {
  const params = new URLSearchParams({ q: query, format: 'jsonv2', countrycodes: 'iq', limit: '12', 'accept-language': 'ar' });
  const response = await fetch(`https://nominatim.openstreetmap.org/search?${params}`, { signal });
  if (!response.ok) throw new Error('البحث الموسع غير متاح الآن. يمكنك البحث ضمن أسماء الخريطة المعروضة.');
  const data: { place_id: number; name?: string; display_name: string; lon: string; lat: string; type: string }[] = await response.json();
  return data.map(item => ({ id: `osm-${item.place_id}`, name: item.name || item.display_name.split(',')[0] || query, subtitle: item.display_name, coordinates: [Number(item.lon), Number(item.lat)] as Coordinate, category: item.type })).filter(place => isInIraqBounds(place.coordinates));
}
export async function calculateTrip(origin: Coordinate, destination: Coordinate, mode: TravelMode, signal: AbortSignal): Promise<Trip> {
  const service = mode === 'car' ? 'routed-car' : 'routed-foot';
  const response = await fetch(`https://routing.openstreetmap.de/${service}/route/v1/driving/${origin.join(',')};${destination.join(',')}?overview=full&geometries=geojson&steps=true`, { signal });
  if (!response.ok) throw new Error('تعذر الاتصال بخدمة المسارات. حاول مجدداً عند توفر الإنترنت.');
  const data: { code: string; routes?: { distance: number; duration: number; geometry: { coordinates: Coordinate[] }; legs: { steps: { distance: number; name: string; maneuver: { type: string; modifier?: string; location: Coordinate } }[] }[] }[] } = await response.json();
  const route = data.routes?.[0];
  if (data.code !== 'Ok' || !route) throw new Error('لا يوجد مسار متاح بين هاتين النقطتين.');
  return { distance: route.distance, duration: route.duration, coordinates: route.geometry.coordinates, steps: route.legs.flatMap(leg => leg.steps.map(step => ({ distance: step.distance, name: step.name, type: step.maneuver.type, modifier: step.maneuver.modifier ?? 'straight', location: step.maneuver.location }))) };
}
export function distanceToRoute(point: Coordinate, route: Coordinate[]) {
  if (route.length < 2) return Infinity;
  const scaleX = 111320 * Math.cos(point[1] * Math.PI / 180);
  const scaleY = 111320;
  let min = Infinity;
  for (let index = 1; index < route.length; index++) {
    const a = route[index - 1], b = route[index];
    if (!a || !b) continue;
    const ax = (a[0] - point[0]) * scaleX, ay = (a[1] - point[1]) * scaleY;
    const bx = (b[0] - point[0]) * scaleX, by = (b[1] - point[1]) * scaleY;
    const dx = bx - ax, dy = by - ay;
    const t = Math.max(0, Math.min(1, -(ax * dx + ay * dy) / (dx * dx + dy * dy || 1)));
    min = Math.min(min, Math.hypot(ax + t * dx, ay + t * dy));
  }
  return min;
}
// A phone often reports a rough network position before or between satellite fixes; never let it replace a sharper recent one.
export function shouldAcceptFix(previous: Position | null, next: Position) {
  if (!previous || next.accuracy <= previous.accuracy * 2) return true;
  return next.timestamp - previous.timestamp > 20000;
}
export function accuracyLabel(meters: number) {
  if (meters <= 25) return 'دقيق · GPS';
  if (meters <= 150) return 'جيد';
  if (meters <= 1500) return 'تقريبي';
  return 'تقريبي جداً · من الشبكة وليس GPS';
}
export function accuracyCircle(center: Coordinate, radius: number, points = 48): Coordinate[] {
  const lat = radius / 111320, lng = lat / Math.cos(center[1] * Math.PI / 180);
  return Array.from({ length: points + 1 }, (_, index) => { const angle = index / points * 2 * Math.PI; return [center[0] + lng * Math.cos(angle), center[1] + lat * Math.sin(angle)] as Coordinate; });
}
