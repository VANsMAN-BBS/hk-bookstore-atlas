import { BOOKSTORE_STATUS_LABELS, DISTRICT_LABELS } from '@hkb/shared';
import type { BookstoreView } from '@/types/views';

export interface BookstoreFilters {
  query: string;
  category: string;
  district: string;
}

export function filterBookstores(
  bookstores: BookstoreView[],
  filters: BookstoreFilters,
): BookstoreView[] {
  const query = filters.query.trim().toLowerCase();
  return bookstores.filter((bookstore) => {
    if (filters.category && !bookstore.categories.some((item) => item.code === filters.category)) {
      return false;
    }
    if (filters.district && !bookstore.locations.some((loc) => loc.district === filters.district)) {
      return false;
    }
    if (!query) return true;

    const haystack: string[] = [
      bookstore.displayName,
      bookstore.nameZh ?? '',
      bookstore.nameEn ?? '',
      bookstore.nameOriginal ?? '',
      bookstore.description ?? '',
      bookstore.operatorName ?? '',
      BOOKSTORE_STATUS_LABELS[bookstore.status],
      ...bookstore.categories.flatMap((item) => [item.nameZh, item.nameEn, item.code]),
      ...bookstore.locations.flatMap((loc) => [
        DISTRICT_LABELS[loc.district] ?? '',
        loc.district,
        loc.branchName ?? '',
        loc.addressZh ?? '',
        loc.addressEn ?? '',
      ]),
    ];
    return haystack.some((value) => value.toLowerCase().includes(query));
  });
}

/** Unique district codes present in the current result set, in dictionary order. */
export function districtsInBookstores(bookstores: BookstoreView[]): string[] {
  const present = new Set<string>();
  for (const bookstore of bookstores) {
    for (const location of bookstore.locations) {
      present.add(location.district);
    }
  }
  return Object.keys(DISTRICT_LABELS).filter((code) => present.has(code));
}
