export function formatDate(value: string | null | undefined): string {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return new Intl.DateTimeFormat('zh-HK', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  }).format(date);
}

export function formatDateTime(value: string | null | undefined): string {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return new Intl.DateTimeFormat('zh-HK', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(date);
}

export function hostnameOf(url: string | null | undefined): string {
  if (!url) return '';
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return url;
  }
}

export function excerpt(text: string | null | undefined, maxLength = 110): string {
  if (!text) return '';
  const clean = text.replace(/\s+/g, ' ').trim();
  return clean.length > maxLength ? `${clean.slice(0, maxLength).trimEnd()}…` : clean;
}

export function googleMapsSearchUrl(location: {
  latitude: number;
  longitude: number;
  googleMapsPlaceId?: string | null;
}): string {
  const params = new URLSearchParams({
    api: '1',
    query: `${location.latitude},${location.longitude}`,
  });
  if (location.googleMapsPlaceId) {
    params.set('query_place_id', location.googleMapsPlaceId);
  }
  return `https://www.google.com/maps/search/?${params.toString()}`;
}

export function googleMapsEmbedUrl(
  apiKey: string,
  location: {
    latitude: number;
    longitude: number;
    googleMapsPlaceId?: string | null;
  },
): string {
  const query = location.googleMapsPlaceId
    ? `place_id:${location.googleMapsPlaceId}`
    : `${location.latitude},${location.longitude}`;
  const params = new URLSearchParams({
    key: apiKey,
    q: query,
    zoom: '17',
    language: 'zh-HK',
  });
  return `https://www.google.com/maps/embed/v1/place?${params.toString()}`;
}
