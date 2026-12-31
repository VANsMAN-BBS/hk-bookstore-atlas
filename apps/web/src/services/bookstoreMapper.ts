import type { BookstoreStatus, CategoryCode, DistrictCode, ImageType } from '@hkb/shared';
import type {
  BookstoreView,
  CategoryView,
  ImageView,
  LocationView,
  OpeningHoursView,
} from '@/types/views';

interface RawCategory {
  code: string;
  name_zh: string;
  name_en: string;
  sort_order: number;
}

interface RawCategoryLink {
  categories: RawCategory | RawCategory[] | null;
}

export interface RawLocation {
  id: string;
  branch_name: string | null;
  district: string;
  address_zh: string | null;
  address_en: string | null;
  latitude: number;
  longitude: number;
  google_maps_place_id: string | null;
  location_note: string | null;
  is_primary: boolean;
}

export interface RawOpeningHours {
  id: string;
  location_id: string | null;
  day_of_week: number | null;
  specific_date: string | null;
  is_closed: boolean;
  is_24_hours: boolean;
  opens_at: string | null;
  closes_at: string | null;
  closes_next_day: boolean;
  valid_from: string | null;
  valid_until: string | null;
  note: string | null;
}

export interface RawImage {
  id: string;
  location_id: string | null;
  storage_path: string;
  storage_bucket?: string;
  image_type: string;
  alt_text_zh: string | null;
  alt_text_en: string | null;
  caption: string | null;
  is_cover: boolean;
  is_public?: boolean;
  review_status?: string;
  created_at?: string;
}

export interface RawBookstore {
  id: string;
  slug: string;
  name_zh: string | null;
  name_en: string | null;
  name_original: string | null;
  description: string | null;
  operator_name: string | null;
  official_website: string | null;
  contact_phone: string | null;
  status: string;
  established_at: string | null;
  verified_at: string | null;
  updated_at: string;
  version: number;
  locations?: RawLocation[] | null;
  bookstore_categories?: RawCategoryLink[] | null;
  opening_hours?: RawOpeningHours[] | null;
  bookstore_images?: RawImage[] | null;
}

function isPublicImage(image: RawImage): boolean {
  return (
    image.is_public === true &&
    image.review_status === 'APPROVED' &&
    (image.storage_bucket === undefined || image.storage_bucket === 'bookstore-public')
  );
}

/**
 * Map a PostgREST row (with embedded relations) to the UI view model.
 * Public-image rules are enforced again here even though RLS already filters
 * anonymous reads: staff/uploaders can legitimately receive private metadata
 * rows, and those must never leak into public catalogue cards.
 */
export function mapBookstoreRow(
  raw: RawBookstore,
  buildPublicUrl: (storagePath: string) => string,
): BookstoreView {
  const displayName = raw.name_zh || raw.name_en || raw.name_original || raw.slug;

  const categories: CategoryView[] = [];
  const seenCategories = new Set<string>();
  for (const link of raw.bookstore_categories ?? []) {
    const category = Array.isArray(link.categories) ? link.categories[0] : link.categories;
    if (!category || seenCategories.has(category.code)) continue;
    seenCategories.add(category.code);
    categories.push({
      code: category.code as CategoryCode,
      nameZh: category.name_zh,
      nameEn: category.name_en,
    });
  }
  categories.sort((a, b) => {
    const orderA =
      (raw.bookstore_categories ?? [])
        .flatMap((link) =>
          Array.isArray(link.categories)
            ? link.categories
            : link.categories
              ? [link.categories]
              : [],
        )
        .find((category) => category.code === a.code)?.sort_order ?? 999;
    const orderB =
      (raw.bookstore_categories ?? [])
        .flatMap((link) =>
          Array.isArray(link.categories)
            ? link.categories
            : link.categories
              ? [link.categories]
              : [],
        )
        .find((category) => category.code === b.code)?.sort_order ?? 999;
    return orderA - orderB || a.code.localeCompare(b.code);
  });

  const locations: LocationView[] = (raw.locations ?? [])
    .map((location) => ({
      id: location.id,
      branchName: location.branch_name,
      district: location.district as DistrictCode,
      addressZh: location.address_zh,
      addressEn: location.address_en,
      latitude: Number(location.latitude),
      longitude: Number(location.longitude),
      googleMapsPlaceId: location.google_maps_place_id,
      locationNote: location.location_note,
      isPrimary: location.is_primary,
    }))
    .sort(
      (a, b) =>
        Number(b.isPrimary) - Number(a.isPrimary) ||
        a.district.localeCompare(b.district) ||
        a.id.localeCompare(b.id),
    );

  const openingHours: OpeningHoursView[] = (raw.opening_hours ?? [])
    .map((hour) => ({
      id: hour.id,
      locationId: hour.location_id,
      dayOfWeek: hour.day_of_week,
      specificDate: hour.specific_date,
      isClosed: hour.is_closed,
      is24Hours: hour.is_24_hours,
      opensAt: hour.opens_at,
      closesAt: hour.closes_at,
      closesNextDay: hour.closes_next_day,
      validFrom: hour.valid_from,
      validUntil: hour.valid_until,
      note: hour.note,
    }))
    .sort(
      (a, b) =>
        Number(a.specificDate !== null) - Number(b.specificDate !== null) ||
        (a.dayOfWeek ?? 8) - (b.dayOfWeek ?? 8) ||
        (a.specificDate ?? '').localeCompare(b.specificDate ?? '') ||
        (a.opensAt ?? '').localeCompare(b.opensAt ?? '') ||
        a.id.localeCompare(b.id),
    );

  const images: ImageView[] = (raw.bookstore_images ?? [])
    .filter(isPublicImage)
    .filter((image) => image.storage_path.length > 0)
    .map((image) => ({
      id: image.id,
      locationId: image.location_id,
      url: buildPublicUrl(image.storage_path),
      storagePath: image.storage_path,
      imageType: image.image_type as ImageType,
      alt: image.alt_text_zh || image.alt_text_en || image.caption || `${displayName} 門店照片`,
      caption: image.caption,
      isCover: image.is_cover,
    }))
    .sort((a, b) => Number(b.isCover) - Number(a.isCover) || a.id.localeCompare(b.id));

  return {
    id: raw.id,
    slug: raw.slug,
    nameZh: raw.name_zh,
    nameEn: raw.name_en,
    nameOriginal: raw.name_original,
    displayName,
    description: raw.description,
    operatorName: raw.operator_name,
    officialWebsite: raw.official_website,
    contactPhone: raw.contact_phone,
    status: raw.status as BookstoreStatus,
    establishedAt: raw.established_at,
    verifiedAt: raw.verified_at,
    updatedAt: raw.updated_at,
    version: Number(raw.version),
    locations,
    categories,
    openingHours,
    images,
    coverImageUrl: images.find((image) => image.isCover)?.url ?? images[0]?.url ?? null,
  };
}
