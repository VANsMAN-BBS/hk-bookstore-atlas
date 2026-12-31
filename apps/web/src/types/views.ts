import type {
  BookstoreStatus,
  CategoryCode,
  ContributionStatus,
  ContributionType,
  DistrictCode,
  ImageType,
} from '@hkb/shared';

export interface LocationView {
  id: string;
  branchName: string | null;
  district: DistrictCode;
  addressZh: string | null;
  addressEn: string | null;
  latitude: number;
  longitude: number;
  googleMapsPlaceId: string | null;
  locationNote: string | null;
  isPrimary: boolean;
}

export interface CategoryView {
  code: CategoryCode;
  nameZh: string;
  nameEn: string;
}

export interface OpeningHoursView {
  id: string;
  locationId: string | null;
  dayOfWeek: number | null;
  specificDate: string | null;
  isClosed: boolean;
  is24Hours: boolean;
  opensAt: string | null;
  closesAt: string | null;
  closesNextDay: boolean;
  validFrom: string | null;
  validUntil: string | null;
  note: string | null;
}

export interface ImageView {
  id: string;
  locationId: string | null;
  url: string;
  storagePath: string;
  imageType: ImageType;
  alt: string;
  caption: string | null;
  isCover: boolean;
}

export interface BookstoreView {
  id: string;
  slug: string;
  nameZh: string | null;
  nameEn: string | null;
  nameOriginal: string | null;
  displayName: string;
  description: string | null;
  operatorName: string | null;
  officialWebsite: string | null;
  contactPhone: string | null;
  status: BookstoreStatus;
  establishedAt: string | null;
  verifiedAt: string | null;
  updatedAt: string;
  version: number;
  locations: LocationView[];
  categories: CategoryView[];
  openingHours: OpeningHoursView[];
  images: ImageView[];
  coverImageUrl: string | null;
}

export interface ContributionView {
  id: string;
  type: ContributionType;
  status: ContributionStatus;
  targetBookstoreId: string | null;
  targetLocationId: string | null;
  payload: Record<string, unknown>;
  reviewNote: string | null;
  createdAt: string;
  updatedAt: string;
  reviewedAt: string | null;
}

export type LoadState<T> =
  | { status: 'loading' }
  | { status: 'ready'; data: T }
  | { status: 'unconfigured' }
  | { status: 'error'; message: string };
