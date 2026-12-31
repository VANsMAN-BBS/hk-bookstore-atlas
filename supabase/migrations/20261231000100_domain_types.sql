-- HK Bookstore Atlas — Stage 1
-- 20261231000100_domain_types.sql
-- Controlled domain types shared by tables, functions and RLS policies.

create schema if not exists private;
revoke all on schema private from public;

-- ANONYMOUS is the unauthenticated Supabase `anon` database role and is not a
-- value in profiles. Every registered profile starts as MEMBER.
create type public.app_role as enum ('MEMBER', 'MODERATOR', 'ADMIN');

create type public.bookstore_status as enum (
  'OPEN',
  'TEMPORARILY_CLOSED',
  'MOVED',
  'PERMANENTLY_CLOSED',
  'UNKNOWN'
);

-- The 18 District Council districts of Hong Kong (DSD / LandsD naming).
create type public.hk_district as enum (
  'CENTRAL_AND_WESTERN',
  'WAN_CHAI',
  'EASTERN',
  'SOUTHERN',
  'YAU_TSIM_MONG',
  'SHAM_SHUIPO',
  'KOWLOON_CITY',
  'WONG_TAI_SIN',
  'KWUN_TONG',
  'KWAI_TSING',
  'TSUEN_WAN',
  'TUEN_MUN',
  'YUEN_LONG',
  'NORTH',
  'TAI_PO',
  'SHA_TIN',
  'SAI_KUNG',
  'ISLANDS'
);

create type public.category_code as enum (
  'GENERAL',
  'INDEPENDENT',
  'SECOND_HAND',
  'FOREIGN_LANGUAGE',
  'ACADEMIC',
  'ART_DESIGN',
  'PHOTOGRAPHY',
  'CHILDREN',
  'COMIC',
  'RELIGIOUS',
  'RARE_BOOKS',
  'USED_COLLECTIBLES',
  'ONLINE_WITH_PHYSICAL_STORE'
);

create type public.image_type as enum (
  'EXTERIOR',
  'INTERIOR',
  'SHELVES',
  'SIGNAGE',
  'BOOK_COLLECTION',
  'OTHER'
);

create type public.image_source_type as enum (
  'USER_UPLOAD',
  'ADMIN_UPLOAD',
  'OFFICIAL_WEBSITE',
  'SOCIAL_MEDIA',
  'OTHER'
);

-- Copyright clearance and review approval are deliberately separate states.
create type public.copyright_status as enum (
  'PENDING',
  'AUTHORIZED',
  'PUBLIC_DOMAIN',
  'LICENSED',
  'REJECTED',
  'UNKNOWN'
);

create type public.image_review_status as enum ('PENDING', 'APPROVED', 'REJECTED');

create type public.contribution_type as enum (
  'NEW_BOOKSTORE',
  'UPDATE_BOOKSTORE',
  'ADD_LOCATION',
  'UPDATE_LOCATION',
  'ADD_IMAGE',
  'REPORT_ERROR'
);

create type public.contribution_status as enum (
  'PENDING',
  'IN_REVIEW',
  'APPROVED',
  'REJECTED',
  'NEEDS_REVISION'
);

create type public.data_source_type as enum (
  'OFFICIAL_WEBSITE',
  'SOCIAL_MEDIA',
  'GOVERNMENT_REGISTRY',
  'PUBLICATION',
  'FIELD_VISIT',
  'COMMUNITY_SUBMISSION',
  'BULK_IMPORT',
  'OTHER'
);
