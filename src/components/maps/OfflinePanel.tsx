import { useEffect, useRef, useState } from 'react';
import { Check, CloudDownload, Info, LoaderCircle, RefreshCw, Trash2, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { CITY_REGIONS, IRAQ_OVERVIEW, deleteRegion, downloadRegion, formatBytes, listRegions, tilesForRegion, viewRegion, type Bounds, type Region, type SavedRegion } from '@/lib/offline-maps';

type Props = { online: boolean; viewBounds: Bounds | null; onChange: (regions: SavedRegion[]) => void };

export default function OfflinePanel({ online, viewBounds, onChange }: Props) {
  const [saved, setSaved] = useState<SavedRegion[]>([]);
  const [progress, setProgress] = useState<{ id: string; done: number; total: number } | null>(null);
  const [error, setError] = useState('');
  const abort = useRef<AbortController | null>(null);
  const report = useRef(onChange); report.current = onChange;
  const refresh = async () => { try { const regions = await listRegions(); setSaved(regions); report.current(regions); } catch { setError('تعذر الوصول إلى مساحة التخزين في هذا الجهاز.'); } };
  useEffect(() => { void refresh(); return () => abort.current?.abort(); }, []);

  const download = async (region: Region) => {
    if (!online) { setError('التنزيل يحتاج إلى الإنترنت. الخرائط المنزّلة سابقاً تبقى متاحة.'); return; }
    const controller = new AbortController(); abort.current = controller;
    setError(''); setProgress({ id: region.id, done: 0, total: 1 });
    try { await downloadRegion(region, (done, total) => setProgress({ id: region.id, done, total }), controller.signal); }
    catch (failure) { if (!controller.signal.aborted) setError(failure instanceof Error && failure.message === 'incomplete' ? 'لم يكتمل التنزيل بسبب ضعف الاتصال. أعد المحاولة.' : 'تعذر التنزيل. تحقق من الاتصال ومساحة التخزين.'); }
    finally { setProgress(null); await refresh(); }
  };
  const remove = async (id: string) => { try { await deleteRegion(id); } catch { setError('تعذر حذف الخريطة.'); } await refresh(); };
  const current = viewBounds ? viewRegion(viewBounds) : null;
  const custom = saved.filter(region => region.id.startsWith('view-'));
  const rows: Region[] = [IRAQ_OVERVIEW, ...custom, ...CITY_REGIONS];
  const total = saved.reduce((sum, region) => sum + region.bytes, 0);

  return <div className="offline-panel">
    <p className="modal-description">نزّل منطقتك عبر الإنترنت مرة واحدة، ثم افتح خريطتها وموقعك عليها دون اتصال.</p>
    <div className="offline-summary"><span>{saved.length ? `${saved.length} خرائط على هذا الجهاز` : 'لا توجد خرائط منزّلة'}</span><strong>{saved.length ? formatBytes(total) : '—'}</strong></div>
    {error && <p className="inline-error" role="alert">{error}</p>}
    <Button className="wide-button" variant="outline" disabled={!current || !!progress || !online} onClick={() => current && void download(current)}><CloudDownload />{current ? `تنزيل المنطقة المعروضة الآن بكل شوارعها` : 'قرّب الخريطة لتنزيل المنطقة المعروضة'}</Button>
    <div className="offline-list">{rows.map(region => {
      const stored = saved.find(item => item.id === region.id);
      const active = progress?.id === region.id ? progress : null;
      return <div className="offline-row" key={region.id}>
        <div className="offline-row-text"><strong>{region.name}</strong><span>{stored ? `${formatBytes(stored.bytes)} · ${new Date(stored.savedAt).toLocaleDateString('ar-IQ')}` : `${region.detail} · ${tilesForRegion(region).length} جزء`}</span>
          {active && <div className="offline-progress" role="progressbar" aria-valuenow={Math.round(active.done / active.total * 100)} aria-valuemin={0} aria-valuemax={100}><i style={{ width: `${active.done / active.total * 100}%` }} /></div>}</div>
        {active ? <><span className="offline-percent">{Math.round(active.done / active.total * 100)}%</span><Button size="icon" variant="ghost" aria-label={`إلغاء تنزيل ${region.name}`} onClick={() => abort.current?.abort()}><X /></Button></>
          : stored ? <><Check className="offline-done" /><Button size="icon" variant="ghost" aria-label={`تحديث خريطة ${region.name}`} title="تحديث" disabled={!!progress || !online} onClick={() => void download(region)}><RefreshCw /></Button><Button size="icon" variant="ghost" aria-label={`حذف خريطة ${region.name}`} title="حذف" disabled={!!progress} onClick={() => void remove(region.id)}><Trash2 /></Button></>
          : <Button size="sm" variant="ghost" className="offline-get" aria-label={`تنزيل خريطة ${region.name}`} disabled={!!progress || !online} onClick={() => void download(region)}>{progress ? <LoaderCircle /> : <CloudDownload />}تنزيل</Button>}
      </div>;
    })}</div>
    <div className="info-band"><Info /><p>دون إنترنت يعمل: عرض الخرائط المنزّلة، موقعك عبر GPS، البوصلة والأماكن المحفوظة. البحث الموسع وحساب المسارات يحتاجان اتصالاً. خارج المناطق المنزّلة تبقى الخريطة فارغة.</p></div>
  </div>;
}
