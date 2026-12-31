import { getSupabaseClient } from '@/lib/supabase';
import type { BookstoreView } from '@/types/views';
import { mapBookstoreRow, type RawBookstore } from './bookstoreMapper';

export const BOOKSTORE_SELECT = `
  id, slug, name_zh, name_en, name_original, description, operator_name,
  official_website, contact_phone, status, established_at, verified_at,
  updated_at, version,
  locations:bookstore_locations(
    id, branch_name, district, address_zh, address_en, latitude, longitude,
    google_maps_place_id, location_note, is_primary
  ),
  bookstore_categories(
    categories(code, name_zh, name_en, sort_order)
  ),
  opening_hours(
    id, location_id, day_of_week, specific_date, is_closed, is_24_hours,
    opens_at, closes_at, closes_next_day, valid_from, valid_until, note
  ),
  bookstore_images(
    id, location_id, storage_path, storage_bucket, image_type, alt_text_zh,
    alt_text_en, caption, is_cover, is_public, review_status, created_at
  )
`;

export type BookstoreLoadResult<T> =
  | { ok: true; data: T }
  | { ok: false; reason: 'not_configured' }
  | { ok: false; reason: 'error'; message: string };

function withPublicImageUrls(rows: RawBookstore[]): BookstoreView[] {
  const client = getSupabaseClient();
  if (!client) return [];
  const bucket = client.storage.from('bookstore-public');
  return rows
    .map((row) => mapBookstoreRow(row, (path) => bucket.getPublicUrl(path).data.publicUrl))
    .sort((a, b) => a.displayName.localeCompare(b.displayName, 'zh-HK'));
}

/**
 * Fetch public bookstores (with locations, categories, hours and only public
 * image metadata). Anonymous RLS on bookstores et al. allows public rows; the
 * mapper re-checks image visibility.
 */
export async function fetchBookstores(): Promise<BookstoreLoadResult<BookstoreView[]>> {
  const client = getSupabaseClient();
  if (!client) {
    return { ok: false, reason: 'not_configured' };
  }
  const { data, error } = await client
    .from('bookstores')
    .select(BOOKSTORE_SELECT)
    .order('slug', { ascending: true });
  if (error) {
    return { ok: false, reason: 'error', message: error.message };
  }
  return { ok: true, data: withPublicImageUrls((data ?? []) as unknown as RawBookstore[]) };
}

export async function fetchBookstoreBySlug(
  slug: string,
): Promise<BookstoreLoadResult<BookstoreView | null>> {
  const client = getSupabaseClient();
  if (!client) {
    return { ok: false, reason: 'not_configured' };
  }
  const { data, error } = await client
    .from('bookstores')
    .select(BOOKSTORE_SELECT)
    .eq('slug', slug)
    .maybeSingle();
  if (error) {
    return { ok: false, reason: 'error', message: error.message };
  }
  if (!data) {
    return { ok: true, data: null };
  }
  return {
    ok: true,
    data: withPublicImageUrls([data as unknown as RawBookstore])[0] ?? null,
  };
}
