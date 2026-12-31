import { describe, expect, it } from 'vitest';
import { mapBookstoreRow, type RawBookstore } from './bookstoreMapper';

const raw: RawBookstore = {
  id: '11111111-1111-4111-8111-111111111111',
  slug: 'mapper-store',
  name_zh: '映射書店',
  name_en: 'Mapper Bookshop',
  name_original: null,
  description: 'Mapper test row',
  operator_name: null,
  official_website: 'https://example.test',
  contact_phone: null,
  status: 'OPEN',
  established_at: '2020-01-02',
  verified_at: '2026-12-01T00:00:00.000Z',
  updated_at: '2026-12-01T00:00:00.000Z',
  version: 3,
  locations: [
    {
      id: 'loc-secondary',
      branch_name: '分店',
      district: 'SHA_TIN',
      address_zh: '沙田',
      address_en: null,
      latitude: 22.382,
      longitude: 114.188,
      google_maps_place_id: null,
      location_note: null,
      is_primary: false,
    },
    {
      id: 'loc-primary',
      branch_name: null,
      district: 'CENTRAL_AND_WESTERN',
      address_zh: '中環',
      address_en: 'Central',
      latitude: 22.2819,
      longitude: 114.1582,
      google_maps_place_id: 'ChIJ-x',
      location_note: null,
      is_primary: true,
    },
  ],
  bookstore_categories: [
    {
      categories: {
        code: 'SECOND_HAND',
        name_zh: '二手書店',
        name_en: 'Second-hand Bookstore',
        sort_order: 30,
      },
    },
    {
      categories: {
        code: 'INDEPENDENT',
        name_zh: '獨立書店',
        name_en: 'Independent Bookstore',
        sort_order: 20,
      },
    },
    // Duplicate link from a join and a missing category must be tolerated.
    {
      categories: {
        code: 'INDEPENDENT',
        name_zh: '獨立書店',
        name_en: 'Independent Bookstore',
        sort_order: 20,
      },
    },
    { categories: null },
  ],
  opening_hours: [
    {
      id: 'hour-2',
      location_id: null,
      day_of_week: 2,
      specific_date: null,
      is_closed: true,
      is_24_hours: false,
      opens_at: null,
      closes_at: null,
      closes_next_day: false,
      valid_from: null,
      valid_until: null,
      note: null,
    },
    {
      id: 'hour-1',
      location_id: null,
      day_of_week: 1,
      specific_date: null,
      is_closed: false,
      is_24_hours: false,
      opens_at: '10:00:00',
      closes_at: '19:00:00',
      closes_next_day: false,
      valid_from: null,
      valid_until: null,
      note: null,
    },
  ],
  bookstore_images: [
    {
      id: 'img-pending',
      location_id: null,
      storage_path: 'user/contrib/pending.jpg',
      storage_bucket: 'bookstore-pending',
      image_type: 'INTERIOR',
      alt_text_zh: '未審核',
      alt_text_en: null,
      caption: null,
      is_cover: true,
      is_public: false,
      review_status: 'PENDING',
    },
    {
      id: 'img-approved',
      location_id: 'loc-primary',
      storage_path: 'store/img-approved/front.jpg',
      storage_bucket: 'bookstore-public',
      image_type: 'EXTERIOR',
      alt_text_zh: '書店門面',
      alt_text_en: null,
      caption: null,
      is_cover: false,
      is_public: true,
      review_status: 'APPROVED',
    },
  ],
};

describe('mapBookstoreRow', () => {
  it('maps relations, sorts deterministically and builds public image URLs only for public approved images', () => {
    const requestedPaths: string[] = [];
    const view = mapBookstoreRow(raw, (path) => {
      requestedPaths.push(path);
      return `https://cdn.example.test/bookstore-public/${path}`;
    });

    expect(view.displayName).toBe('映射書店');
    expect(view.version).toBe(3);
    expect(view.locations.map((location) => location.id)).toEqual(['loc-primary', 'loc-secondary']);
    expect(view.categories.map((category) => category.code)).toEqual([
      'INDEPENDENT',
      'SECOND_HAND',
    ]);
    expect(view.openingHours.map((hour) => hour.id)).toEqual(['hour-1', 'hour-2']);
    expect(view.images).toHaveLength(1);
    expect(view.images[0]).toMatchObject({
      id: 'img-approved',
      alt: '書店門面',
      url: 'https://cdn.example.test/bookstore-public/store/img-approved/front.jpg',
    });
    // Pending image metadata (which staff/uploader RLS may return) never leaks.
    expect(requestedPaths).toEqual(['store/img-approved/front.jpg']);
    expect(view.coverImageUrl).toBe(view.images[0]!.url);
  });

  it('falls back to the first public image when no cover is flagged, and to a null URL when none exist', () => {
    const noCover = mapBookstoreRow(
      {
        ...raw,
        bookstore_images: raw.bookstore_images!.map((image) => ({ ...image, is_cover: false })),
      },
      (path) => `https://cdn.example.test/${path}`,
    );
    expect(noCover.coverImageUrl).toBe(noCover.images[0]!.url);

    const noPublicImages = mapBookstoreRow(
      {
        ...raw,
        bookstore_images: raw.bookstore_images!.filter((image) => !image.is_public),
      },
      (path) => `https://cdn.example.test/${path}`,
    );
    expect(noPublicImages.images).toEqual([]);
    expect(noPublicImages.coverImageUrl).toBeNull();
  });

  it('uses the slug as a last-resort display name when every name is null', () => {
    const view = mapBookstoreRow(
      { ...raw, name_zh: null, name_en: null, name_original: null, bookstore_images: [] },
      (path) => path,
    );
    expect(view.displayName).toBe('mapper-store');
    expect(view.coverImageUrl).toBeNull();
  });
});
