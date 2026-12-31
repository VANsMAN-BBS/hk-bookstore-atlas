import { describe, expect, it } from 'vitest';
import {
  compareProfiles,
  findNewSubmissionDuplicates,
  findUpdateConflictCandidates,
  profileFromNewInput,
  profileFromSnapshotBookstore,
  type NewSubmissionCandidate,
} from '../src/duplicates';
import { parseIssueFormBody } from '../src/issueBody';
import { validateNewSubmission, type NewBookstoreInput } from '../src/validation';
import {
  emptySnapshot,
  fixedBookstore,
  makeSnapshot,
  newSubmissionInput,
  renderIssueBody,
  type IssueInput,
} from './fixtures';

function newInput(overrides: IssueInput = {}): NewBookstoreInput {
  const result = validateNewSubmission(
    parseIssueFormBody(renderIssueBody('new-bookstore', newSubmissionInput(overrides))),
  );
  if (!result.normalized) {
    throw new Error(
      `fixture invalid: ${result.errors.map((issue) => `${issue.code}:${issue.field}`).join(', ')}`,
    );
  }
  return result.normalized;
}

describe('duplicate candidate detection', () => {
  it('marks an exact normalised Chinese name against the snapshot as DEFINITE', () => {
    const snapshot = makeSnapshot([
      { ...fixedBookstore(), name_zh: '田園書屋', name_en: 'Garden Bookshop' },
    ]);
    const result = findNewSubmissionDuplicates(
      newInput({
        text: {
          name_zh: ' 田園書屋 ',
          name_en: '',
          official_website: '',
          social_links: '',
          contact_phone: '',
        },
      }),
      10,
      snapshot,
      [],
    );
    expect(result.highest).toBe('DEFINITE');
    expect(result.candidates[0]).toMatchObject({
      level: 'DEFINITE',
      source: 'snapshot',
      reference: 'sample-bookshop',
    });
    expect(result.candidates[0]?.reasons.join(' ')).toContain('中文名稱');
  });

  it('marks a branch variant as SUSPECTED (same brand, not an automatic rejection)', () => {
    const snapshot = makeSnapshot([
      { ...fixedBookstore(), name_zh: '田園書屋', name_en: 'Garden Bookshop' },
    ]);
    const result = findNewSubmissionDuplicates(
      newInput({
        text: {
          name_zh: '田園書屋（銅鑼灣分店）',
          name_en: '',
          official_website: '',
          social_links: '',
          contact_phone: '',
          address: '香港銅鑼灣示例街 9 號',
        },
        options: { categories: ['獨立書店（INDEPENDENT）'] },
      }),
      11,
      snapshot,
      [],
    );
    expect(result.highest).toBe('SUSPECTED');
    expect(result.candidates[0]?.level).toBe('SUSPECTED');
    expect(result.candidates[0]?.reasons.join(' ')).toMatch(/分店|核心名稱|相似/);
  });

  it('treats an alias matching another bookstore name as DEFINITE', () => {
    const snapshot = makeSnapshot([
      { ...fixedBookstore(), name_zh: '另一個名字', name_en: null, name_original: '田園書屋' },
    ]);
    const result = findNewSubmissionDuplicates(
      newInput({
        text: {
          name_zh: '全新名字',
          name_en: '',
          name_original: '田園書屋',
          official_website: '',
          social_links: '',
          contact_phone: '',
        },
      }),
      12,
      snapshot,
      [],
    );
    expect(result.highest).toBe('DEFINITE');
    expect(result.candidates[0]?.reasons.join(' ')).toContain('別名');
  });

  it('matches the same website or social handle regardless of URL formatting', () => {
    const snapshot = makeSnapshot([
      {
        ...fixedBookstore(),
        name_zh: '完全不同名稱',
        name_en: 'Different Name',
        official_website: 'https://www.garden-bookshop.example.test/',
        contact_phone: null,
      },
    ]);
    const byWebsite = findNewSubmissionDuplicates(
      newInput({
        text: {
          name_zh: '新店',
          name_en: '',
          name_original: '',
          official_website: 'HTTPS://GARDEN-BOOKSHOP.example.test/?ref=issue',
          social_links: '',
          contact_phone: '',
        },
      }),
      13,
      snapshot,
      [],
    );
    expect(byWebsite.highest).toBe('DEFINITE');
    expect(byWebsite.candidates[0]?.reasons.join(' ')).toContain('官方網站');

    const base = fixedBookstore();
    const otherSnapshot = makeSnapshot([
      {
        ...base,
        name_zh: '完全不同名稱',
        name_en: 'Different Name',
        official_website: null,
        contact_phone: null,
        sources: [
          ...base.sources,
          {
            ...base.sources[0]!,
            id: '55555555-5555-4555-8555-555555555552',
            source_type: 'SOCIAL_MEDIA',
            source_url: 'https://www.instagram.com/gardenbookshop/',
          },
        ],
      },
    ]);
    const bySocial = findNewSubmissionDuplicates(
      newInput({
        text: {
          name_zh: '新店',
          name_en: '',
          name_original: '',
          official_website: '',
          social_links: 'https://instagram.com/gardenbookshop/',
          contact_phone: '',
        },
      }),
      14,
      otherSnapshot,
      [],
    );
    expect(bySocial.highest).toBe('DEFINITE');
    expect(bySocial.candidates[0]?.reasons.join(' ')).toContain('社交媒體');
  });

  it('matches the same address within the same district and ignores the same address in another district', () => {
    const snapshot = makeSnapshot([
      {
        ...fixedBookstore(),
        name_zh: '名稱不同',
        name_en: null,
        official_website: null,
        contact_phone: null,
        locations: [
          {
            ...fixedBookstore().locations[0]!,
            address_zh: '香港中環皇后大道中 100 號 1 樓',
            address_en: null,
            district: 'CENTRAL_AND_WESTERN',
          },
        ],
      },
    ]);
    const sameDistrict = findNewSubmissionDuplicates(newInput(), 15, snapshot, []);
    expect(sameDistrict.highest).toBe('DEFINITE');
    expect(sameDistrict.candidates[0]?.reasons.join(' ')).toContain('地址');

    const otherDistrict = findNewSubmissionDuplicates(
      newInput({
        text: {
          district: '沙田區（SHA_TIN）',
          name_zh: '完全不同的書店',
          name_en: '',
          name_original: '',
          official_website: '',
          social_links: '',
          contact_phone: '',
        },
      }),
      16,
      snapshot,
      [],
    );
    expect(otherDistrict.candidates.some((candidate) => candidate.level === 'DEFINITE')).toBe(
      false,
    );
    expect(otherDistrict.highest).toBe('NONE');
  });

  it('classifies a shared phone, similar Chinese name and similar English name as SUSPECTED only', () => {
    const snapshot = makeSnapshot([
      {
        ...fixedBookstore(),
        name_zh: '田園書店',
        name_en: 'Garden Bookstore',
        official_website: null,
        contact_phone: '+852 2123 4567',
        locations: [
          {
            ...fixedBookstore().locations[0]!,
            address_zh: '香港南區完全不同街 88 號',
            address_en: null,
            district: 'SOUTHERN',
          },
        ],
      },
    ]);
    const result = findNewSubmissionDuplicates(
      newInput({ text: { social_links: '', official_website: '' } }),
      17,
      snapshot,
      [],
    );
    expect(result.highest).toBe('SUSPECTED');
    const reasons = result.candidates[0]?.reasons.join(' ') ?? '';
    expect(reasons).toMatch(/電話|相似/);
    expect(result.candidates.every((candidate) => candidate.level === 'SUSPECTED')).toBe(true);
  });

  it('returns NONE for clearly different bookstores', () => {
    const snapshot = makeSnapshot([
      {
        ...fixedBookstore(),
        name_zh: '商務印書館',
        name_en: 'Commercial Press',
        official_website: 'https://cp.example.test',
        contact_phone: '+852 9999 0000',
        locations: [
          {
            ...fixedBookstore().locations[0]!,
            address_zh: '香港東區某處 1 號',
            address_en: null,
            district: 'EASTERN',
          },
        ],
      },
    ]);
    const result = findNewSubmissionDuplicates(
      newInput({
        text: {
          name_zh: '三聯書店',
          name_en: 'Joint Publishing',
          name_original: '',
          social_links: '',
          official_website: '',
          contact_phone: '',
        },
      }),
      18,
      snapshot,
      [],
    );
    expect(result.highest).toBe('NONE');
    expect(result.candidates).toEqual([]);
  });

  it('compares against other open submissions but never against itself', () => {
    const otherInput = newInput({ text: { name_zh: '田園書屋', name_en: 'Garden Bookshop' } });
    const subject = newInput({
      text: {
        name_zh: '田園書屋',
        name_en: 'Garden Bookshop',
        official_website: '',
        social_links: '',
        contact_phone: '',
      },
    });
    const others: NewSubmissionCandidate[] = [
      { issueNumber: 22, label: '田園書屋', input: otherInput },
      {
        issueNumber: 23,
        label: '其他',
        input: newInput({
          text: {
            name_zh: '其他書店',
            name_en: 'Other',
            name_original: '',
            official_website: '',
            social_links: '',
            contact_phone: '',
            address: '香港北區某路 2 號',
            district: '北區（NORTH）',
          },
        }),
      },
    ];
    const result = findNewSubmissionDuplicates(subject, 21, emptySnapshot(), others);
    expect(result.highest).toBe('DEFINITE');
    expect(result.candidates.map((candidate) => candidate.issueNumber)).toEqual([22]);
    expect(result.candidates[0]?.source).toBe('open-issue');

    // When the subject itself is listed (same issue number) it is ignored.
    const selfOnly = findNewSubmissionDuplicates(subject, 22, emptySnapshot(), [
      { issueNumber: 22, label: 'self', input: otherInput },
    ]);
    expect(selfOnly.highest).toBe('NONE');
  });

  it('flags other open updates targeting the same bookstore', () => {
    const result = findUpdateConflictCandidates('bookstore-1', 30, [
      { issueNumber: 31, targetId: 'bookstore-1', label: '示例書店', slug: 'sample-bookshop' },
      { issueNumber: 32, targetId: 'bookstore-2', label: '另一書店', slug: 'other' },
      { issueNumber: 30, targetId: 'bookstore-1', label: '示例書店', slug: 'sample-bookshop' },
    ]);
    expect(result.highest).toBe('SUSPECTED');
    expect(result.candidates).toHaveLength(1);
    expect(result.candidates[0]).toMatchObject({
      issueNumber: 31,
      source: 'open-issue',
      level: 'SUSPECTED',
    });
  });

  it('keeps profiles independent of the classification helper', () => {
    const snapshotProfile = profileFromSnapshotBookstore(fixedBookstore());
    expect(snapshotProfile.reference).toBe('sample-bookshop');
    expect(compareProfiles(snapshotProfile, snapshotProfile)?.level).toBe('DEFINITE');
    const inputProfile = profileFromNewInput(newInput(), { issueNumber: 5 });
    expect(inputProfile.reference).toBe('issue #5');
  });
});
