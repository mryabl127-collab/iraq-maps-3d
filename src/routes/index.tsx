import { createFileRoute } from '@tanstack/react-router';
import MapsApp from '@/components/maps/MapsApp';

export const Route = createFileRoute('/')({
  head: () => ({ meta: [
    { title: 'Iraq Maps 3D | خرائط العراق' },
    { name: 'description', content: 'استكشف خريطة العراق الحقيقية، ابحث عن الأماكن واعرض مسارات المشي والسيارة مع Iraq Maps 3D.' },
    { property: 'og:title', content: 'Iraq Maps 3D | خرائط العراق' },
    { property: 'og:description', content: 'خريطة تفاعلية للعراق بتجربة عربية ومنظور ثلاثي الأبعاد حيث تتوفر بيانات المباني.' },
    { property: 'og:type', content: 'website' },
    { name: 'twitter:card', content: 'summary_large_image' },
  ] }),
  component: MapsApp,
});
