import { describe, expect, it } from 'vitest';
import { makeBookstoreView, makeSecondBookstoreView } from '@/test/fixtures';
import { districtsInBookstores, filterBookstores } from './searchBookstores';

const first = makeBookstoreView();
const second = makeSecondBookstoreView();
const all = [first, second];

describe('filterBookstores', () => {
  it('returns all bookstores when filters are empty', () => {
    expect(filterBookstores(all, { query: '', category: '', district: '' })).toHaveLength(2);
  });

  it('filters by category and district codes', () => {
    expect(
      filterBookstores(all, { query: '', category: 'SECOND_HAND', district: '' }).map(
        (item) => item.slug,
      ),
    ).toEqual(['sample-bookshop']);
    expect(
      filterBookstores(all, { query: '', category: '', district: 'SHA_TIN' }).map(
        (item) => item.slug,
      ),
    ).toEqual(['sample-bookshop', 'second-bookshop']);
    expect(
      filterBookstores(all, { query: '', category: 'ART_DESIGN', district: 'SHA_TIN' }).map(
        (item) => item.slug,
      ),
    ).toEqual(['second-bookshop']);
    expect(filterBookstores(all, { query: '', category: 'COMIC', district: '' })).toEqual([]);
  });

  it('searches names, addresses, districts, categories and descriptions case-insensitively', () => {
    expect(
      filterBookstores(all, { query: 'example street', category: '', district: '' }).map(
        (item) => item.slug,
      ),
    ).toEqual(['sample-bookshop']);
    expect(
      filterBookstores(all, { query: '沙田', category: '', district: '' }).map((item) => item.slug),
    ).toEqual(['sample-bookshop', 'second-bookshop']);
    expect(
      filterBookstores(all, { query: '藝術設計', category: '', district: '' }).map(
        (item) => item.slug,
      ),
    ).toEqual(['second-bookshop']);
    expect(
      filterBookstores(all, { query: 'SECOND-HAND', category: '', district: '' }).map(
        (item) => item.slug,
      ),
    ).toEqual(['sample-bookshop']);
    expect(filterBookstores(all, { query: 'not-there', category: '', district: '' })).toEqual([]);
  });

  it('lists districts present in the data in dictionary order', () => {
    expect(districtsInBookstores(all)).toEqual(['CENTRAL_AND_WESTERN', 'SHA_TIN']);
    expect(districtsInBookstores([second])).toEqual(['SHA_TIN']);
  });
});
