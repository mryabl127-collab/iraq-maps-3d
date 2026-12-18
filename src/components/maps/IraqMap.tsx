import { useEffect, useRef, useState } from 'react';
import * as maplibregl from 'maplibre-gl';
import { type Map as LibreMap, type StyleSpecification, type GeoJSONSource } from 'maplibre-gl';
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url';
import rtlUrl from '@/vendor/mapbox-gl-rtl-text.js?url';
import { OFFLINE_SCHEME, loadMapStyle, offlineProtocol, type Bounds } from '@/lib/offline-maps';
import { BAGHDAD, accuracyCircle, isInIraqBounds, type Coordinate, type Place, type Position, type Trip } from '@/lib/maps';

export type MapCommand = { type: 'zoom-in' | 'zoom-out' | 'north' | 'fly' | 'iraq'; coordinates?: Coordinate; sequence: number };
type Props = { is3D: boolean; selected: Place | null; position: Position | null; trip: Trip | null; following: boolean; command: MapCommand | null; onSelect: (place: Place) => void; onReady: () => void; onError: (message: string) => void; onPlaces: (places: Place[]) => void; onView: (coordinates: Coordinate, zoom: number, bearing: number, bounds: Bounds) => void };
let protocolReady = false;

function token(name: string) {
  const value = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  // MapLibre needs sRGB strings; the design system remains in OKLCH.
  const canvas = document.createElement('canvas'); canvas.width = 1; canvas.height = 1;
  const context = canvas.getContext('2d');
  if (!context) return value;
  context.fillStyle = value; context.fillRect(0, 0, 1, 1);
  const pixel = context.getImageData(0, 0, 1, 1).data;
  return `rgb(${pixel[0]}, ${pixel[1]}, ${pixel[2]})`;
}

export default function IraqMap({ is3D, selected, position, trip, following, command, onSelect, onReady, onError, onPlaces, onView }: Props) {
  const container = useRef<HTMLDivElement>(null);
  const mapRef = useRef<LibreMap | null>(null);
  const callbacks = useRef({ onSelect, onReady, onError, onPlaces, onView });
  callbacks.current = { onSelect, onReady, onError, onPlaces, onView };
  const selectedMarker = useRef<maplibregl.Marker | null>(null);
  const locationMarker = useRef<maplibregl.Marker | null>(null);
  const ready = useRef(false);
  const [mapVersion, setMapVersion] = useState(0);

  useEffect(() => {
    const element = container.current;
    if (!element) return;
    let cancelled = false;
    let instance: LibreMap | null = null;
    let starting = false;
    maplibregl.setWorkerUrl(workerUrl);
    if (!protocolReady) { maplibregl.addProtocol(OFFLINE_SCHEME, offlineProtocol); protocolReady = true; }
    // The Arabic shaping plugin ships inside the app so labels also render without a connection.
    if (maplibregl.getRTLTextPluginStatus() === 'unavailable') void maplibregl.setRTLTextPlugin(rtlUrl, true).catch(() => callbacks.current.onError('تعذر تحميل تنسيق أسماء الخريطة العربية.'));
    const start = async () => {
    if (instance || starting) return;
    starting = true;
    let mapStyle: StyleSpecification;
    try { mapStyle = await loadMapStyle() as unknown as StyleSpecification; }
    catch { starting = false; if (!cancelled) callbacks.current.onError('لا يوجد اتصال ولا توجد خريطة منزّلة على هذا الجهاز. اتصل بالإنترنت مرة واحدة ونزّل منطقتك.'); return; }
    starting = false;
    if (cancelled) return;
    const map = new maplibregl.Map({ container: element, style: mapStyle, center: BAGHDAD, zoom: 13.5, minZoom: 4, maxZoom: 19, pitch: 0, maxPitch: 70, attributionControl: false, canvasContextAttributes: { antialias: true }, renderWorldCopies: false });
    instance = map; mapRef.current = map; setMapVersion(version => version + 1);
    map.addControl(new maplibregl.AttributionControl({ compact: true }), 'bottom-right');
    let styled = false;
    map.on('load', () => {
      if (cancelled) return;
      const style = map.getStyle() as StyleSpecification;
      for (const layer of style.layers) {
        const id = layer.id;
        if (layer.type === 'background') map.setPaintProperty(id, 'background-color', token('--map-land'));
        if (layer.type === 'fill') {
          map.setPaintProperty(id, 'fill-color', token(id === 'water' ? '--map-water' : id === 'building' ? '--map-building' : /wood|park/.test(id) ? '--map-park' : '--map-land'));
          if (id === 'building') map.setPaintProperty(id, 'fill-opacity', 0.6);
        }
        if (layer.type === 'line' && /highway|road/.test(id)) {
          map.setPaintProperty(id, 'line-color', token(/casing/.test(id) ? '--map-road-casing' : /major|motorway/.test(id) ? '--map-road-main' : /minor/.test(id) ? '--map-road-minor' : '--map-road-local'));
          if (/minor/.test(id)) map.setPaintProperty(id, 'line-width', ['interpolate', ['linear'], ['zoom'], 10, 0.5, 14, 1.25, 18, 4]);
          if (/major_inner/.test(id)) map.setPaintProperty(id, 'line-width', ['interpolate', ['linear'], ['zoom'], 8, 1, 13, 2.5, 18, 10]);
        }
        if (layer.type === 'line' && id === 'waterway') map.setPaintProperty(id, 'line-color', token('--map-water'));
        if (layer.type === 'symbol') {
          map.setPaintProperty(id, 'text-color', token('--map-label'));
          map.setPaintProperty(id, 'text-halo-color', token('--map-land'));
          map.setPaintProperty(id, 'text-halo-width', 1.7);
          if (layer.layout?.['text-field']) map.setLayoutProperty(id, 'text-field', ['coalesce', ['get', 'name:ar'], ['get', 'name'], ['get', 'name:en']]);
        }
      }
      map.addLayer({ id: 'iraq-buildings-3d', type: 'fill-extrusion', source: 'openmaptiles', 'source-layer': 'building', minzoom: 14, filter: ['>', ['coalesce', ['get', 'render_height'], 0], 0], layout: { visibility: 'none' }, paint: { 'fill-extrusion-color': token('--map-building-3d'), 'fill-extrusion-height': ['coalesce', ['get', 'render_height'], 0], 'fill-extrusion-base': ['coalesce', ['get', 'render_min_height'], 0], 'fill-extrusion-opacity': 0.85 } });
      map.addLayer({ id: 'iraq-pois', type: 'circle', source: 'openmaptiles', 'source-layer': 'poi', minzoom: 14, paint: { 'circle-radius': 3.5, 'circle-color': token('--primary'), 'circle-stroke-width': 1.5, 'circle-stroke-color': token('--map-land') } });
      map.addSource('accuracy', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
      map.addLayer({ id: 'accuracy-area', type: 'fill', source: 'accuracy', paint: { 'fill-color': token('--route'), 'fill-opacity': 0.14 } });
      map.addSource('trip', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
      map.addLayer({ id: 'trip-casing', type: 'line', source: 'trip', layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': token('--route-halo'), 'line-width': 9 } });
      map.addLayer({ id: 'trip-line', type: 'line', source: 'trip', layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': token('--route'), 'line-width': 5 } });
      styled = true;
      ready.current = true;
      callbacks.current.onReady();
      readPlaces();
    });
    function readPlaces() {
      if (!styled) return;
      const places = new Map<string, Place>();
      for (const sourceLayer of ['poi', 'place', 'transportation_name']) {
        for (const feature of map.querySourceFeatures('openmaptiles', { sourceLayer })) {
          const properties = feature.properties;
          const name = String(properties?.['name:ar'] || properties?.['name'] || '');
          if (!name) continue;
          const geometry = feature.geometry;
          let coordinate: number[] | undefined;
          if (geometry.type === 'Point') coordinate = geometry.coordinates;
          if (geometry.type === 'LineString') coordinate = geometry.coordinates[Math.floor(geometry.coordinates.length / 2)];
          if (!coordinate || coordinate[0] === undefined || coordinate[1] === undefined) continue;
          const coordinates: Coordinate = [coordinate[0], coordinate[1]];
          if (!isInIraqBounds(coordinates)) continue;
          const category = String(properties?.['class'] || sourceLayer);
          const key = `${name}-${coordinates.map(n => n.toFixed(3)).join(',')}`;
          places.set(key, { id: key, name, subtitle: sourceLayer === 'transportation_name' ? 'شارع · OpenStreetMap' : sourceLayer === 'poi' ? 'مكان · OpenStreetMap' : 'منطقة · OpenStreetMap', coordinates, category });
        }
      }
      callbacks.current.onPlaces(Array.from(places.values()));
    }
    map.on('idle', readPlaces);
    map.on('moveend', () => { const center = map.getCenter(); const box = map.getBounds(); callbacks.current.onView([center.lng, center.lat], map.getZoom(), map.getBearing(), [box.getWest(), box.getSouth(), box.getEast(), box.getNorth()]); });
    const selectPoint = (lng: number, lat: number, point: maplibregl.Point) => {
      if (!styled) return;
      const features = map.queryRenderedFeatures(point);
      const named = features.find(feature => feature.properties?.['name'] || feature.properties?.['name:ar']);
      const name = String(named?.properties?.['name:ar'] || named?.properties?.['name'] || 'نقطة على الخريطة');
      callbacks.current.onSelect({ id: `point-${lng.toFixed(6)}-${lat.toFixed(6)}`, name, subtitle: 'موقع محدد على الخريطة', coordinates: [lng, lat], category: String(named?.properties?.['class'] || 'point') });
    };
    map.on('click', event => selectPoint(event.lngLat.lng, event.lngLat.lat, event.point));
    map.on('contextmenu', event => { event.originalEvent.preventDefault(); selectPoint(event.lngLat.lng, event.lngLat.lat, event.point); });
    map.on('error', event => { if (event.error?.message.includes('WebGL')) callbacks.current.onError('تعذر تشغيل الخريطة. تأكد من تفعيل تسريع الرسوم في جهازك.'); });
    };
    void start();
    const retry = () => void start();
    window.addEventListener('online', retry);
    return () => { cancelled = true; window.removeEventListener('online', retry); ready.current = false; selectedMarker.current?.remove(); locationMarker.current?.remove(); locationMarker.current = null; instance?.remove(); mapRef.current = null; };
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const apply = () => {
      if (!map.getLayer('iraq-buildings-3d')) return;
      map.setLayoutProperty('iraq-buildings-3d', 'visibility', is3D ? 'visible' : 'none');
      map.easeTo({ pitch: is3D ? 58 : 0, bearing: is3D ? -20 : 0, duration: 950, ...(is3D && map.getZoom() < 14 ? { zoom: 14.6 } : {}) });
    };
    if (ready.current) apply(); else map.once('load', apply);
    return () => { map.off('load', apply); };
  }, [is3D, mapVersion]);
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    selectedMarker.current?.remove();
    selectedMarker.current = null;
    if (!selected) return;
    const element = document.createElement('div'); element.className = 'destination-marker';
    element.innerHTML = '<span></span>';
    selectedMarker.current = new maplibregl.Marker({ element, anchor: 'bottom' }).setLngLat(selected.coordinates).addTo(map);
    if (!trip) map.flyTo({ center: selected.coordinates, zoom: Math.max(14, map.getZoom()), duration: 1000 });
  }, [selected, trip, mapVersion]);
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !position) return;
    const first = !locationMarker.current;
    if (!locationMarker.current) {
      const element = document.createElement('div'); element.className = 'position-marker';
      element.innerHTML = '<div class="position-arrow"></div>';
      locationMarker.current = new maplibregl.Marker({ element, rotationAlignment: 'map' }).setLngLat(position.coordinates).addTo(map);
    }
    locationMarker.current.setLngLat(position.coordinates).setRotation(position.heading ?? 0);
    (map.getSource('accuracy') as GeoJSONSource | undefined)?.setData({ type: 'Feature', properties: {}, geometry: { type: 'Polygon', coordinates: [accuracyCircle(position.coordinates, position.accuracy)] } });
    if (!following) return;
    // The first fix zooms to street level; later fixes only keep the person centred.
    if (first) map.flyTo({ center: position.coordinates, zoom: Math.max(map.getZoom(), position.accuracy > 1500 ? 12 : 16), duration: 900 });
    else map.easeTo({ center: position.coordinates, duration: 600 });
  }, [position, following, mapVersion]);
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const apply = () => {
      const source = map.getSource('trip') as GeoJSONSource | undefined;
      if (!source) return;
      source.setData(trip ? { type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: trip.coordinates } } : { type: 'FeatureCollection', features: [] });
      if (trip && trip.coordinates.length) {
        const first = trip.coordinates[0];
        if (!first) return;
        const bounds = trip.coordinates.reduce((box, point) => box.extend(point), new maplibregl.LngLatBounds(first, first));
        map.fitBounds(bounds, { padding: { top: 110, bottom: 180, left: 90, right: window.innerWidth > 900 ? 420 : 45 }, maxZoom: 16, duration: 1000 });
      }
    };
    if (ready.current) apply(); else map.once('load', apply);
    return () => { map.off('load', apply); };
  }, [trip, mapVersion]);
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !command) return;
    if (command.type === 'zoom-in') map.zoomIn();
    if (command.type === 'zoom-out') map.zoomOut();
    if (command.type === 'north') map.easeTo({ bearing: 0, duration: 500 });
    if (command.type === 'fly' && command.coordinates) map.flyTo({ center: command.coordinates, zoom: 14.5, duration: 900 });
    if (command.type === 'iraq') map.fitBounds([[38.8, 29], [48.7, 37.5]], { padding: 80, duration: 1000 });
  }, [command]);
  return <div ref={container} className="map-surface" aria-label="خريطة العراق التفاعلية" />;
}
