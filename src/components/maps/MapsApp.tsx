import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { ClientOnly } from '@tanstack/react-router';
import { ArrowLeft, ArrowUp, ArrowUpLeft, ArrowUpRight, Bookmark, Building2, Car, Check, ChevronDown, ChevronLeft, CloudDownload, Compass, Copy, Crosshair, Fuel, GraduationCap, Hospital, Info, Layers3, LoaderCircle, LocateFixed, Map as MapIcon, MapPin, Menu, Minus, Navigation, Plus, Search, Settings2, Share2, ShoppingBag, Users, Utensils, Volume2, Wifi, WifiOff, X, Footprints } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { BAGHDAD, CITIES, calculateTrip, distanceToRoute, filterPlaces, formatDistance, formatDuration, accuracyLabel, isInIraqBounds, searchIraq, shouldAcceptFix, stepInstruction, type Coordinate, type Place, type Position, type TravelMode, type Trip } from '@/lib/maps';
import { listRegions, type Bounds, type SavedRegion } from '@/lib/offline-maps';
import OfflinePanel from './OfflinePanel';
import type { MapCommand } from './IraqMap';

const IraqMap = lazy(() => import('./IraqMap'));
type Tab = 'explore' | 'location' | 'saved' | 'people';
type Panel = 'offline' | 'cities' | 'about' | null;
const CATEGORIES = [ { id: 'hospital', label: 'مستشفيات', icon: Hospital }, { id: 'restaurant', label: 'مطاعم', icon: Utensils }, { id: 'shop', label: 'أسواق', icon: ShoppingBag }, { id: 'school', label: 'تعليم', icon: GraduationCap }, { id: 'fuel', label: 'وقود', icon: Fuel } ];

function PlaceIcon({ category }: { category: string }) {
  if (/hospital|health|clinic/.test(category)) return <Hospital />;
  if (/restaurant|cafe|food/.test(category)) return <Utensils />;
  if (/school|college|university/.test(category)) return <GraduationCap />;
  if (/shop|market/.test(category)) return <ShoppingBag />;
  if (category === 'city') return <Building2 />;
  return <MapPin />;
}
function MapLoading() { return <div className="map-loading"><Layers3 /><LoaderCircle className="animate-spin" /><span>جاري فتح خريطة العراق…</span></div>; }

export default function MapsApp() {
  const [is3D, setIs3D] = useState(false);
  const [ready, setReady] = useState(false);
  const [tab, setTab] = useState<Tab>('explore');
  const [panel, setPanel] = useState<Panel>(null);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState('');
  const [remoteResults, setRemoteResults] = useState<Place[]>([]);
  const [mapPlaces, setMapPlaces] = useState<Place[]>([]);
  const [category, setCategory] = useState('');
  const [selected, setSelected] = useState<Place | null>(null);
  const [saved, setSaved] = useState<Place[]>([]);
  const [position, setPosition] = useState<Position | null>(null);
  const [locating, setLocating] = useState(false);
  const [following, setFollowing] = useState(false);
  const [gpsError, setGpsError] = useState('');
  const [online, setOnline] = useState(true);
  const [notice, setNotice] = useState('');
  const [origin, setOrigin] = useState<{ coordinates: Coordinate; name: string } | null>(null);
  const [pickingOrigin, setPickingOrigin] = useState(false);
  const [mode, setMode] = useState<TravelMode>('car');
  const [trip, setTrip] = useState<Trip | null>(null);
  const [routing, setRouting] = useState(false);
  const [routeError, setRouteError] = useState('');
  const [navigating, setNavigating] = useState(false);
  const [command, setCommand] = useState<MapCommand | null>(null);
  const [view, setView] = useState<{ coordinates: Coordinate; zoom: number; bearing: number; bounds: Bounds | null }>({ coordinates: BAGHDAD, zoom: 13.5, bearing: 0, bounds: null });
  const [offlineMaps, setOfflineMaps] = useState<SavedRegion[]>([]);
  const lastFix = useRef<Position | null>(null);
  const [heading, setHeading] = useState<number | null>(null);
  const [compassActive, setCompassActive] = useState(false);
  const [compassError, setCompassError] = useState('');
  const gpsWatch = useRef<number | null>(null);
  const routeAbort = useRef<AbortController | null>(null);
  const searchAbort = useRef<AbortController | null>(null);
  const sequence = useRef(0);
  const lastReroute = useRef(0);
  const storageReady = useRef(false);
  const activeStep = trip && position ? trip.steps.reduce((best, step, index) => {
    const currentDistance = Math.hypot(step.location[0] - position.coordinates[0], step.location[1] - position.coordinates[1]);
    const bestStep = trip.steps[best];
    return bestStep && currentDistance >= Math.hypot(bestStep.location[0] - position.coordinates[0], bestStep.location[1] - position.coordinates[1]) ? best : index;
  }, 0) : 0;

  useEffect(() => {
    setOnline(navigator.onLine);
    const update = () => setOnline(navigator.onLine);
    window.addEventListener('online', update); window.addEventListener('offline', update);
    try {
      const stored: unknown = JSON.parse(localStorage.getItem('iraq-maps-saved') ?? '[]');
      if (Array.isArray(stored)) setSaved(stored.filter((item): item is Place => typeof item === 'object' && item !== null && typeof item.name === 'string' && typeof item.id === 'string' && typeof item.subtitle === 'string' && typeof item.category === 'string' && Array.isArray(item.coordinates) && item.coordinates.length === 2 && item.coordinates.every((n: unknown) => typeof n === 'number' && Number.isFinite(n))));
    } catch { setNotice('تعذر قراءة الأماكن المحفوظة على هذا الجهاز.'); }
    storageReady.current = true;
    void listRegions().then(setOfflineMaps).catch(() => undefined);
    return () => { window.removeEventListener('online', update); window.removeEventListener('offline', update); if (gpsWatch.current !== null) navigator.geolocation.clearWatch(gpsWatch.current); routeAbort.current?.abort(); searchAbort.current?.abort(); };
  }, []);
  useEffect(() => { if (!storageReady.current) return; try { localStorage.setItem('iraq-maps-saved', JSON.stringify(saved)); } catch { setNotice('تعذر حفظ المكان. مساحة التخزين غير متاحة.'); } }, [saved]);
  useEffect(() => { if (!notice) return; const timer = window.setTimeout(() => setNotice(''), 6000); return () => clearTimeout(timer); }, [notice]);
  useEffect(() => {
    if (!compassActive) return;
    const listener = (event: DeviceOrientationEvent) => {
      const ios = event as DeviceOrientationEvent & { webkitCompassHeading?: number };
      if (ios.webkitCompassHeading !== undefined) setHeading(ios.webkitCompassHeading);
      else if (event.absolute && event.alpha !== null) setHeading((360 - event.alpha) % 360);
    };
    window.addEventListener('deviceorientationabsolute', listener);
    window.addEventListener('deviceorientation', listener);
    const timer = setTimeout(() => setCompassError('إذا لم يظهر اتجاه، فقد لا يتيح جهازك مستشعر البوصلة للمتصفح.'), 5000);
    return () => { window.removeEventListener('deviceorientationabsolute', listener); window.removeEventListener('deviceorientation', listener); clearTimeout(timer); };
  }, [compassActive]);

  const sendCommand = (type: MapCommand['type'], coordinates?: Coordinate) => setCommand({ type, sequence: ++sequence.current, ...(coordinates ? { coordinates } : {}) });
  const requestLocation = () => {
    setGpsError(''); setLocating(true); setFollowing(true);
    if (!navigator.geolocation) { setGpsError('تحديد الموقع غير متاح في هذا المتصفح.'); setLocating(false); return; }
    if (gpsWatch.current !== null) navigator.geolocation.clearWatch(gpsWatch.current);
    gpsWatch.current = navigator.geolocation.watchPosition(result => {
      const coordinates: Coordinate = [result.coords.longitude, result.coords.latitude];
      const course = result.coords.heading;
      const fix: Position = { coordinates, accuracy: result.coords.accuracy, heading: course !== null && Number.isFinite(course) ? course : null, timestamp: result.timestamp };
      setLocating(false);
      if (!shouldAcceptFix(lastFix.current, fix)) return;
      lastFix.current = fix; setPosition(fix); setOrigin({ coordinates, name: 'موقعي الحالي' });
      setGpsError(!isInIraqBounds(coordinates) ? 'موقعك الحالي خارج نطاق العراق. لا تزال إحداثيات جهازك ظاهرة.' : fix.accuracy > 1500 ? 'الموقع تقريبي من الشبكة. فعّل GPS وقف في مكان مفتوح للحصول على موقع دقيق.' : '');
    }, error => {
      setLocating(false);
      // A timeout only means no satellite fix yet; the watch keeps running and corrects itself.
      if (error.code === 3) { setGpsError('ما زال البحث عن إشارة GPS جارياً. قف في مكان مفتوح.'); return; }
      setFollowing(false);
      setGpsError(error.code === 1 ? (window.self !== window.top ? 'المعاينة المضمّنة تمنع الوصول إلى الموقع. افتح التطبيق في نافذة مستقلة أو من تطبيق Android.' : 'لم يُسمح بالوصول إلى موقعك. فعّل إذن الموقع لهذا التطبيق من إعدادات الجهاز.') : 'تعذر تحديد الموقع. تأكد من تشغيل خدمة الموقع (GPS) في الجهاز.');
    }, { enableHighAccuracy: true, maximumAge: 0, timeout: 30000 });
  };
  const requestCompass = async () => {
    setCompassError('');
    if (typeof DeviceOrientationEvent === 'undefined') { setCompassError('البوصلة غير متاحة في هذا الجهاز.'); return; }
    const orientation = DeviceOrientationEvent as typeof DeviceOrientationEvent & { requestPermission?: () => Promise<string> };
    try {
      if (orientation.requestPermission && await orientation.requestPermission() !== 'granted') { setCompassError('لم يُسمح باستخدام مستشعر البوصلة.'); return; }
      setCompassActive(true); sendCommand('north');
    } catch { setCompassError('البوصلة غير متاحة في هذا الجهاز.'); }
  };
  const runSearch = async (text = query) => {
    if (!text.trim()) return;
    setQuery(text); setMobileOpen(true); setSelected(null); setTab('explore'); setCategory(''); setSearchError(''); setSearching(true); setRemoteResults([]);
    searchAbort.current?.abort(); const controller = new AbortController(); searchAbort.current = controller;
    if (!online) { setSearchError('لا يوجد اتصال. البحث الموسع يحتاج إلى الإنترنت.'); setSearching(false); return; }
    const timeout = setTimeout(() => controller.abort(), 14000);
    try { setRemoteResults(await searchIraq(text, controller.signal)); }
    catch (error) { if (searchAbort.current === controller) setSearchError(error instanceof Error && error.name !== 'AbortError' ? error.message : 'تعذر البحث الموسع. النتائج من الخريطة المعروضة.'); }
    finally { clearTimeout(timeout); if (searchAbort.current === controller) setSearching(false); }
  };
  const choosePlace = useCallback((place: Place) => {
    if (pickingOrigin) { setOrigin({ coordinates: place.coordinates, name: place.name }); setPickingOrigin(false); setNotice('تم تحديد نقطة الانطلاق'); return; }
    routeAbort.current?.abort(); setRouting(false); setSelected(place); setTrip(null); setNavigating(false); setRouteError(''); setMobileOpen(true);
  }, [pickingOrigin]);
  const clearSelected = () => { routeAbort.current?.abort(); setRouting(false); setSelected(null); setTrip(null); setNavigating(false); setRouteError(''); setPickingOrigin(false); };
  const makeRoute = async (travelMode = mode, routeOrigin = origin) => {
    if (!selected || !routeOrigin) { setRouteError('حدد موقعك أو اختر نقطة انطلاق على الخريطة أولاً.'); return; }
    if (!online) { setRouteError('حساب المسارات في هذه النسخة يحتاج إلى الإنترنت.'); return; }
    routeAbort.current?.abort(); const controller = new AbortController(); routeAbort.current = controller;
    setRouting(true); setRouteError(''); setMode(travelMode); setTrip(null);
    const timeout = setTimeout(() => controller.abort(), 25000);
    try { const result = await calculateTrip(routeOrigin.coordinates, selected.coordinates, travelMode, controller.signal); if (routeAbort.current === controller) setTrip(result); }
    catch (error) { if (routeAbort.current === controller) setRouteError(error instanceof Error && error.name !== 'AbortError' ? error.message : 'انتهت مهلة حساب المسار. حاول مجدداً.'); }
    finally { clearTimeout(timeout); if (routeAbort.current === controller) setRouting(false); }
  };
  useEffect(() => {
    if (!navigating || !position || !trip || routing || !online) return;
    if (distanceToRoute(position.coordinates, trip.coordinates) > Math.max(60, position.accuracy * 2) && Date.now() - lastReroute.current > 15000) {
      lastReroute.current = Date.now(); void makeRoute(mode, { coordinates: position.coordinates, name: 'موقعي الحالي' });
    }
  }, [position, navigating, online, trip]);
  const toggleSaved = (place: Place) => {
    const exists = saved.some(item => item.id === place.id);
    setSaved(previous => exists ? previous.filter(item => item.id !== place.id) : [...previous, place]);
    setNotice(exists ? 'تمت إزالة المكان من المحفوظات' : 'تم حفظ المكان على هذا الجهاز');
  };
  const sharePlace = async (place: Place) => {
    const url = `https://www.openstreetmap.org/?mlat=${place.coordinates[1]}&mlon=${place.coordinates[0]}#map=16/${place.coordinates[1]}/${place.coordinates[0]}`;
    try { if (navigator.share) await navigator.share({ title: place.name, text: `${place.name} · Iraq Maps 3D`, url }); else { await navigator.clipboard.writeText(`${place.name}\n${url}`); setNotice('تم نسخ رابط الموقع للمشاركة'); } }
    catch (error) { if (!(error instanceof Error && error.name === 'AbortError')) setNotice('تعذرت المشاركة. يمكنك نسخ الإحداثيات من تفاصيل الموقع.'); }
  };
  const copyCoordinates = async (coordinates: Coordinate) => { try { await navigator.clipboard.writeText(`${coordinates[1].toFixed(6)}, ${coordinates[0].toFixed(6)}`); setNotice('تم نسخ الإحداثيات'); } catch { setNotice('لم يسمح المتصفح بنسخ الإحداثيات.'); } };
  const changeTab = (next: Tab) => { clearSelected(); setTab(next); setMobileOpen(true); if (next === 'location') requestLocation(); };
  const updatePlaces = useCallback((places: Place[]) => setMapPlaces(places), []);
  const updateView = useCallback((coordinates: Coordinate, zoom: number, bearing: number, bounds: Bounds) => setView({ coordinates, zoom, bearing, bounds }), []);
  const loaded = useCallback(() => setReady(true), []);
  const reportMapError = useCallback((message: string) => setNotice(message), []);
  const localResults = filterPlaces([...CITIES, ...mapPlaces], query);
  const results = query ? [...remoteResults, ...localResults.filter(item => !remoteResults.some(remote => remote.name === item.name))].slice(0, 30) : category ? mapPlaces.filter(place => {
    if (category === 'hospital') return /hospital|health|clinic/.test(place.category);
    if (category === 'restaurant') return /restaurant|cafe|food/.test(place.category);
    if (category === 'shop') return /shop|market|supermarket/.test(place.category);
    if (category === 'school') return /school|college|university/.test(place.category);
    return place.category === category;
  }).slice(0, 20) : mapPlaces.filter(place => !['transportation_name', 'place', 'suburb', 'neighbourhood'].includes(place.category)).slice(0, 5);
  const list = tab === 'saved' ? saved : results;
  const city = CITIES.reduce((closest, current) => Math.hypot(current.coordinates[0] - view.coordinates[0], current.coordinates[1] - view.coordinates[1]) < Math.hypot(closest.coordinates[0] - view.coordinates[0], closest.coordinates[1] - view.coordinates[1]) ? current : closest, CITIES[0] ?? { name: 'العراق', coordinates: BAGHDAD });
  const isSaved = selected ? saved.some(place => place.id === selected.id) : false;
  const currentStep = trip?.steps[activeStep];

  return <main className="maps-app dark" dir="rtl">
    <ClientOnly fallback={<MapLoading />}><Suspense fallback={<MapLoading />}><IraqMap is3D={is3D} selected={selected} position={position && position.heading === null && heading !== null ? { ...position, heading } : position} trip={trip} following={following} command={command} onSelect={choosePlace} onReady={loaded} onError={reportMapError} onPlaces={updatePlaces} onView={updateView} /></Suspense></ClientOnly>
    {!ready && <div className="map-loading-status glass"><LoaderCircle className="animate-spin" />جاري تحميل الخريطة…</div>}
    <div className="map-vignette" />
    <header className="app-header">
      <div className="brand"><div className="brand-mark"><Layers3 /></div><div><h1 dir="ltr">Iraq Maps <span>3D</span></h1><p>كل الطرق تؤدي إلى العراق</p></div></div>
      <Button variant="ghost" className="city-selector glass" onClick={() => setPanel('cities')}><MapPin /><span>{city.name}، العراق</span><ChevronDown /></Button>
      <div className="header-actions"><span className={`connection-status ${online ? '' : 'disconnected'}`}>{online ? <Wifi /> : <WifiOff />}<span>{online ? 'متصل بالإنترنت' : 'دون اتصال'}</span><i /></span><Button variant="outline" className="offline-button glass" onClick={() => setPanel('offline')}><CloudDownload /><span>الخرائط دون إنترنت</span></Button><Button size="icon" variant="ghost" className="menu-button glass" aria-label="حول التطبيق" title="حول التطبيق" onClick={() => setPanel('about')}><Menu /></Button></div>
    </header>

    <div className="map-toolbar" dir="ltr">
      <Button className={`map-tool glass ${is3D ? 'active' : ''}`} variant="ghost" aria-label={is3D ? 'العودة إلى 2D' : 'تفعيل 3D'} title={is3D ? 'العودة إلى 2D' : 'عرض المباني ثلاثية الأبعاد'} disabled={!ready} onClick={() => setIs3D(previous => !previous)}><span>{is3D ? '2D' : '3D'}</span></Button>
      <Button className="map-tool glass compass-button" variant="ghost" aria-label="اتجاه الشمال" title="اتجاه الشمال" onClick={() => sendCommand('north')}><span className="north-letter">N</span><Compass /></Button>
      <div className="zoom-tools glass"><Button className="map-tool" variant="ghost" aria-label="تكبير الخريطة" title="تكبير" onClick={() => sendCommand('zoom-in')}><Plus /></Button><div /><Button className="map-tool" variant="ghost" aria-label="تصغير الخريطة" title="تصغير" onClick={() => sendCommand('zoom-out')}><Minus /></Button></div>
      <Button className={`map-tool glass ${following ? 'active' : ''}`} variant="ghost" aria-label="تحديد موقعي" title="تحديد موقعي" onClick={requestLocation}>{locating ? <LoaderCircle className="animate-spin" /> : <LocateFixed />}</Button>
      <Button className="map-tool glass" variant="ghost" aria-label="عرض العراق بالكامل" title="عرض العراق بالكامل" onClick={() => sendCommand('iraq')}><MapIcon /></Button>
    </div>
    <div className="map-view-label glass"><span className="live-dot" /><span>{is3D ? 'منظور ثلاثي الأبعاد' : 'خريطة الشوارع'}</span><span className="view-label-divider" /><span dir="ltr">{is3D ? '3D' : '2D'}</span></div>
    {pickingOrigin && <div className="pick-origin glass"><Crosshair /><span>اختر نقطة الانطلاق على الخريطة</span><Button size="icon" variant="ghost" aria-label="إلغاء اختيار نقطة الانطلاق" onClick={() => setPickingOrigin(false)}><X /></Button></div>}
    {!online && <div className="offline-alert glass"><WifiOff /><span>{offlineMaps.length ? 'دون اتصال: تُعرض الخرائط المنزّلة وموقعك عبر GPS.' : 'انقطع الاتصال. لم تُنزّل خريطة للعمل دون إنترنت.'}</span></div>}
    {navigating && currentStep && <div className="navigation-banner glass"><ArrowUp /><div><strong>{formatDistance(currentStep.distance)}</strong><p>{stepInstruction(currentStep)}</p></div><Button size="icon" variant="ghost" aria-label="قراءة التعليمات" onClick={() => { if ('speechSynthesis' in window) { const utterance = new SpeechSynthesisUtterance(stepInstruction(currentStep)); utterance.lang = 'ar-IQ'; window.speechSynthesis.cancel(); window.speechSynthesis.speak(utterance); } else setNotice('قراءة التعليمات غير متاحة في هذا المتصفح.'); }}><Volume2 /></Button></div>}

    <aside className={`explore-panel glass ${mobileOpen ? 'mobile-open' : ''} ${selected ? 'has-selected' : ''}`} aria-label="الأماكن والملاحة">
      <div className="mobile-panel-handle" />
      <div className="panel-topline"><span className="eyebrow">{selected ? 'تفاصيل المكان' : tab === 'saved' ? 'أماكنك المفضلة' : tab === 'location' ? 'الموقع المباشر' : tab === 'people' ? 'مشاركة المواقع' : 'استكشف العراق'}</span><Button size="icon" variant="ghost" className="panel-close" aria-label="إغلاق لوحة الأماكن" onClick={() => { setMobileOpen(false); if (selected) clearSelected(); }}><X /></Button></div>
      {selected ? <>
        <div className="selected-heading"><div className="selected-place-icon"><PlaceIcon category={selected.category} /></div><div><h2>{selected.name}</h2><p>{selected.subtitle}</p></div></div>
        <div className="coordinates-row"><MapPin /><span dir="ltr">{selected.coordinates[1].toFixed(5)}, {selected.coordinates[0].toFixed(5)}</span><Button variant="ghost" size="icon" title="نسخ الإحداثيات" aria-label="نسخ الإحداثيات" onClick={() => void copyCoordinates(selected.coordinates)}><Copy /></Button></div>
        <div className="place-actions"><Button variant={isSaved ? 'secondary' : 'ghost'} onClick={() => toggleSaved(selected)}><Bookmark className={isSaved ? 'fill-current' : ''} />{isSaved ? 'محفوظ' : 'حفظ'}</Button><Button variant="ghost" onClick={() => void sharePlace(selected)}><Share2 />مشاركة</Button></div>
        <div className="route-planner"><h3><Navigation />الاتجاهات</h3><div className="origin-picker"><div><span className="origin-dot" /><span>{origin?.name ?? 'نقطة الانطلاق'}</span></div><Button size="sm" variant="ghost" onClick={() => { setPickingOrigin(true); setMobileOpen(false); }}>اختيار على الخريطة</Button></div><Button className="use-location" variant="ghost" onClick={requestLocation}>{locating ? <LoaderCircle className="animate-spin" /> : <LocateFixed />}استخدام موقعي الحالي</Button>
          <div className="travel-modes"><Button variant="ghost" className={mode === 'car' ? 'selected' : ''} onClick={() => { setMode('car'); if (trip) void makeRoute('car'); }}><Car />بالسيارة</Button><Button variant="ghost" className={mode === 'foot' ? 'selected' : ''} onClick={() => { setMode('foot'); if (trip) void makeRoute('foot'); }}><Footprints />مشياً</Button></div>
          {routeError && <p className="inline-error" role="alert">{routeError}</p>}{gpsError && <p className="inline-error" role="alert">{gpsError}</p>}
          {trip ? <><div className="trip-summary"><strong>{formatDuration(trip.duration)}</strong><span>{formatDistance(trip.distance)}</span><span className="route-type">{mode === 'car' ? 'بالسيارة' : 'مشياً'}</span></div><Button className="route-button" disabled={routing} onClick={() => { if (navigating) { setNavigating(false); setFollowing(false); } else if (position) { setNavigating(true); setFollowing(true); setMobileOpen(false); } else setRouteError('المسار جاهز. لبدء متابعة الحركة، فعّل موقع الجهاز أولاً.'); }}><Navigation />{navigating ? 'إيقاف متابعة الرحلة' : 'بدء متابعة الرحلة'}</Button><div className="route-steps">{trip.steps.map((step, index) => <div className="route-step" key={`${index}-${step.name}`}>{step.modifier.includes('left') ? <ArrowUpLeft /> : step.modifier.includes('right') ? <ArrowUpRight /> : step.type === 'arrive' ? <MapPin /> : <ArrowUp />}<div><p>{stepInstruction(step)}</p><span>{formatDistance(step.distance)}</span></div></div>)}</div></> : <Button className="route-button" disabled={routing || locating} onClick={() => void makeRoute()}>{routing ? <LoaderCircle className="animate-spin" /> : <Navigation />}{routing ? 'جاري حساب المسار…' : 'عرض الطريق'}</Button>}
        </div>
      </> : tab === 'location' ? <>
        <h2>أنت هنا</h2><div className="location-visual"><LocateFixed /></div><h3 className="location-title">{position ? 'تم تحديد موقعك' : locating ? 'جاري تحديد موقعك…' : 'موقع الجهاز'}</h3>{position && <><div className="coordinates-row"><MapPin /><span dir="ltr">{position.coordinates[1].toFixed(6)}, {position.coordinates[0].toFixed(6)}</span><Button variant="ghost" size="icon" title="نسخ الإحداثيات" aria-label="نسخ إحداثيات موقعي" onClick={() => void copyCoordinates(position.coordinates)}><Copy /></Button></div><div className="location-details"><span>دقة الموقع</span><strong>± {Math.round(position.accuracy)} م · {accuracyLabel(position.accuracy)}</strong></div><div className="location-details"><span>اتجاه الحركة</span><strong>{position.heading !== null ? `${Math.round(position.heading)}°` : 'غير متاح'}</strong></div><Button className="route-button" onClick={() => { sendCommand('fly', position.coordinates); setFollowing(true); }}><LocateFixed />العودة إلى موقعي</Button><Button className="wide-button" variant="outline" onClick={() => setFollowing(previous => !previous)}>{following ? <Check /> : <Navigation />}{following ? 'متابعة الحركة مفعّلة' : 'متابعة الحركة'}</Button></>}{gpsError && <p className="inline-error" role="alert">{gpsError}</p>}{!position && <Button className="route-button" onClick={requestLocation} disabled={locating}>{locating ? <LoaderCircle className="animate-spin" /> : <LocateFixed />}تحديد الموقع</Button>}<div className="compass-details"><div><Compass /><span>بوصلة الجهاز</span><strong>{heading !== null ? `${Math.round(heading)}°` : '—'}</strong></div><Button variant="outline" className="wide-button" onClick={() => void requestCompass()}>تفعيل البوصلة</Button>{heading === null && compassError && <p className="small-note">{compassError}</p>}</div>
      </> : tab === 'people' ? <>
        <h2>موقع يجمعنا</h2><div className="location-visual"><Users /></div><p className="section-description">شارك رابط مكان مع الأهل والأصدقاء.</p><Button className="route-button" onClick={() => void sharePlace({ id: 'shared-center', name: 'موقع على خريطة العراق', subtitle: '', category: 'point', coordinates: position?.coordinates ?? view.coordinates })}><Share2 />مشاركة {position ? 'موقعي' : 'مركز الخريطة'}</Button><div className="info-band"><Info /><p>المشاركة ترسل نقطة ثابتة، وليست تتبعاً مباشراً للأشخاص.</p></div>
      </> : <>
        <h2>{tab === 'saved' ? 'أماكن تستحق العودة' : 'إلى أين تود الذهاب؟'}</h2>
        {tab === 'explore' && <><form className="search-box" onSubmit={event => { event.preventDefault(); void runSearch(); }}><Button type="submit" variant="ghost" size="icon" aria-label="البحث عن مكان" title="البحث">{searching ? <LoaderCircle className="animate-spin" /> : <Search />}</Button><Input aria-label="اسم المكان أو الشارع" placeholder="ابحث عن مكان، شارع أو مدينة…" value={query} onChange={event => { setQuery(event.target.value); setRemoteResults([]); setSearchError(''); }} />{query && <Button type="button" variant="ghost" size="icon" aria-label="مسح البحث" onClick={() => { searchAbort.current?.abort(); setSearching(false); setQuery(''); setRemoteResults([]); setSearchError(''); }}><X /></Button>}</form>
          <div className="category-grid">{CATEGORIES.map(item => <Button variant="ghost" key={item.id} className={`category-button ${category === item.id ? 'category-active' : ''}`} onClick={() => { setQuery(''); setCategory(previous => previous === item.id ? '' : item.id); }}><span className={`category-icon category-${item.id}`}><item.icon /></span><span>{item.label}</span></Button>)}</div>
          {!query && !category && <><div className="section-heading"><h3>وجهتك القادمة</h3><span>العراق</span></div><div className="city-grid">{CITIES.slice(0, 4).map((item, index) => <Button key={item.id} variant="ghost" className={`city-tile city-tile-${index}`} onClick={() => { sendCommand('fly', item.coordinates); setNotice(`الخريطة الآن في ${item.name}`); }}><Building2 /><span>{item.name}</span><ChevronLeft /></Button>)}</div></>}
        </>}
        <div className="section-heading results-heading"><h3>{tab === 'saved' ? 'المحفوظات' : query ? 'نتائج البحث' : category ? CATEGORIES.find(item => item.id === category)?.label : 'أماكن على الخريطة'}</h3><span>{tab === 'saved' ? `${saved.length} أماكن` : <><span className="live-dot" />{query && remoteResults.length ? 'OpenStreetMap' : 'ضمن الخريطة'}</>}</span></div>
        {searchError && <p className="small-note" role="status">{searchError}</p>}
        <div className="place-list">{list.length ? list.map(place => <Button variant="ghost" className="place-row" key={place.id} onClick={() => choosePlace(place)}><span className="place-row-icon"><PlaceIcon category={place.category} /></span><span className="place-row-text"><strong>{place.name}</strong><span>{place.subtitle}</span></span><ChevronLeft /></Button>) : <div className="empty-state">{searching ? <LoaderCircle className="animate-spin" /> : tab === 'saved' ? <Bookmark /> : <MapPin />}<strong>{searching ? 'جاري البحث عن وجهتك' : tab === 'saved' ? 'رحلاتك المفضلة تبدأ هنا' : ready ? 'لا توجد نتائج في هذه المنطقة' : 'جاري تحميل الأماكن'}</strong><p>{tab === 'saved' ? 'الأماكن التي تحفظها ستظهر هنا.' : 'قرّب الخريطة أو انتقل إلى منطقة أخرى.'}</p></div>}</div>
        {!query && tab === 'explore' && <div className="map-data-note"><span className="data-mark"><Layers3 /></span><div><strong>بيانات OpenStreetMap</strong><p>أماكن حقيقية، تتجدد مع الخريطة</p></div><Check /></div>}
      </>}
      <div className="panel-footer"><span>Iraq Maps 3D</span><Button variant="ghost" size="sm" onClick={() => setPanel('about')}><Info />حول الخريطة</Button></div>
    </aside>

    <div className="map-bottom-area">
      {trip && <div className="floating-trip glass"><Navigation /><strong>{formatDuration(trip.duration)}</strong><span>{formatDistance(trip.distance)}</span><Button variant="ghost" size="icon" aria-label="إغلاق المسار" onClick={() => { setTrip(null); setNavigating(false); }}><X /></Button></div>}
      <nav className="bottom-nav glass" aria-label="الأقسام الرئيسية">{([{ id: 'location', name: 'موقعي', icon: Navigation }, { id: 'explore', name: 'الأماكن', icon: MapPin }, { id: 'saved', name: 'المحفوظة', icon: Bookmark }, { id: 'people', name: 'المشاركة', icon: Users }] as const).map(item => <Button variant="ghost" key={item.id} className={`nav-item ${tab === item.id ? 'nav-active' : ''}`} onClick={() => changeTab(item.id)}><item.icon /><span>{item.name}</span>{tab === item.id && <i />}</Button>)}</nav>
    </div>
    <div className="map-coordinates"><span className="coordinate-cross"><Plus /></span><span dir="ltr">{view.coordinates[1].toFixed(4)}° N &nbsp; {view.coordinates[0].toFixed(4)}° E</span><span className="coordinate-divider" /><span dir="ltr">Z {view.zoom.toFixed(1)}</span></div>
    <Button variant="ghost" className="mobile-search glass" onClick={() => { setMobileOpen(true); setTab('explore'); clearSelected(); }}><Search /><span>ابحث عن وجهتك…</span><Settings2 /></Button>
    {notice && <div className="toast-message glass" role="status"><Info /><span>{notice}</span><Button size="icon" variant="ghost" aria-label="إغلاق التنبيه" onClick={() => setNotice('')}><X /></Button></div>}
    {panel && <Dialog open onOpenChange={open => { if (!open) setPanel(null); }}><DialogContent dir="rtl" className="app-modal glass [&>button]:hidden"><DialogDescription className="sr-only">معلومات خريطة العراق وخيارات العرض</DialogDescription><div className="modal-heading"><DialogTitle className="tracking-normal">{panel === 'offline' ? 'الخرائط دون إنترنت' : panel === 'cities' ? 'اختر وجهتك في العراق' : 'حول Iraq Maps 3D'}</DialogTitle><Button size="icon" variant="ghost" aria-label="إغلاق النافذة" onClick={() => setPanel(null)}><X /></Button></div>
      {panel === 'cities' ? <div className="cities-list">{CITIES.map(item => <Button className="place-row" variant="ghost" key={item.id} onClick={() => { sendCommand('fly', item.coordinates); setPanel(null); }}><span className="place-row-icon"><Building2 /></span><span className="place-row-text"><strong>{item.name}</strong><span>{item.subtitle}</span></span><ChevronLeft /></Button>)}</div> : panel === 'offline' ? <OfflinePanel online={online} viewBounds={view.bounds} onChange={setOfflineMaps} /> : <><div className="about-brand"><Layers3 /><strong dir="ltr">Iraq Maps 3D</strong><span>خرائط العراق</span></div><div className="about-details"><p>خريطة فعلية مبنية على OpenStreetMap، يعرضها MapLibre عبر OpenFreeMap.</p><p>تظهر المباني ثلاثية الأبعاد حيث توفر البيانات ارتفاعاتها؛ لا تتوفر مجسمات تفصيلية أو أسماء عربية لكل المواقع.</p><p>المسارات من OSRM على شبكة الطرق، وليست مسافة مستقيمة. الخدمات العامة قد تكون بطيئة أو غير متاحة.</p><p>الخرائط التي تنزّلها تُعرض دون إنترنت مع موقعك عبر GPS. البحث الموسع وحساب المسارات يحتاجان اتصالاً؛ لا يوجد محرك توجيه محلي.</p></div><div className="about-links"><a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">© OpenStreetMap contributors</a><a href="https://openfreemap.org" target="_blank" rel="noreferrer">OpenFreeMap</a></div></>}
    </DialogContent></Dialog>}
  </main>;
}
