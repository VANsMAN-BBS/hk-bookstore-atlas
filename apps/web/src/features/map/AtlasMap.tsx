import { useEffect, useRef } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { DISTRICT_LABELS, HK_MAP_CENTER } from '@hkb/shared';
import { appPath } from '@/lib/basePath';
import type { BookstoreView, LocationView } from '@/types/views';

const OSM_TILE_URL = 'https://tile.openstreetmap.org/{z}/{x}/{y}.png';
const OSM_ATTRIBUTION =
  '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors';

function createMarkerIcon(): L.DivIcon {
  return L.divIcon({
    className: 'atlas-marker-wrap',
    html: '<span class="atlas-marker-pin"><span class="atlas-marker-dot"></span></span>',
    iconSize: [26, 34],
    iconAnchor: [13, 32],
    popupAnchor: [0, -28],
  });
}

/** Build popup content with DOM nodes + textContent (no untrusted HTML). */
function createPopupContent(bookstore: BookstoreView, location: LocationView): HTMLElement {
  const root = document.createElement('div');
  root.className = 'atlas-popup';

  if (bookstore.coverImageUrl) {
    const image = document.createElement('img');
    image.src = bookstore.coverImageUrl;
    image.alt = `${bookstore.displayName} 門店照片`;
    image.loading = 'lazy';
    image.className = 'atlas-popup-image';
    root.appendChild(image);
  }

  const title = document.createElement('p');
  title.className = 'atlas-popup-title';
  title.textContent = bookstore.displayName;
  root.appendChild(title);

  const meta = document.createElement('p');
  meta.className = 'atlas-popup-meta';
  meta.textContent = [DISTRICT_LABELS[location.district], location.addressZh ?? location.addressEn]
    .filter(Boolean)
    .join(' · ');
  root.appendChild(meta);

  const link = document.createElement('a');
  link.href = appPath(`bookstores/${bookstore.slug}`);
  link.className = 'atlas-popup-link';
  link.textContent = '查看書店資料 →';
  root.appendChild(link);

  return root;
}

/**
 * Real Leaflet + OpenStreetMap overview map. Only public bookstores loaded
 * from Supabase are plotted; when none are available the map simply shows
 * Hong Kong with no fabricated markers. Tiles are requested directly by the
 * browser under the OSM tile usage policy (attribution, no bulk scraping).
 */
export function AtlasMap({ bookstores }: { bookstores: BookstoreView[] }) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const layerRef = useRef<L.LayerGroup | null>(null);
  const fittedRef = useRef(false);

  useEffect(() => {
    if (!containerRef.current || mapRef.current) {
      return;
    }
    const map = L.map(containerRef.current, {
      center: [HK_MAP_CENTER.latitude, HK_MAP_CENTER.longitude],
      zoom: HK_MAP_CENTER.zoom,
      minZoom: 10,
      maxZoom: 18,
      scrollWheelZoom: false,
      zoomControl: true,
    });
    L.tileLayer(OSM_TILE_URL, {
      maxZoom: 19,
      attribution: OSM_ATTRIBUTION,
    }).addTo(map);
    layerRef.current = L.layerGroup().addTo(map);
    mapRef.current = map;

    return () => {
      map.remove();
      mapRef.current = null;
      layerRef.current = null;
      fittedRef.current = false;
    };
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    const layer = layerRef.current;
    if (!map || !layer) {
      return;
    }
    layer.clearLayers();
    const points: L.LatLngExpression[] = [];
    const icon = createMarkerIcon();

    for (const bookstore of bookstores) {
      const location = bookstore.locations.find((loc) => loc.isPrimary) ?? bookstore.locations[0];
      if (!location) continue;
      const marker = L.marker([location.latitude, location.longitude], {
        icon,
        title: bookstore.displayName,
        alt: `${bookstore.displayName}（${DISTRICT_LABELS[location.district]}）`,
      });
      marker.bindPopup(createPopupContent(bookstore, location), {
        minWidth: 210,
        maxWidth: 260,
        className: 'atlas-popup-shell',
      });
      marker.addTo(layer);
      points.push([location.latitude, location.longitude]);
    }

    if (points.length > 0 && !fittedRef.current) {
      map.fitBounds(L.latLngBounds(points).pad(0.25), { maxZoom: 14 });
      fittedRef.current = true;
    }
  }, [bookstores]);

  return (
    <div
      ref={containerRef}
      className="atlas-map h-[400px] w-full sm:h-[480px]"
      role="application"
      aria-label="香港書店地圖：標記顯示已審核的公開書店位置"
    />
  );
}
