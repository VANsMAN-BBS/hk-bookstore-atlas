import { describe, expect, it } from 'vitest';
import { FORM_TEMPLATES } from '../src/forms';
import { parseOpeningHoursText } from '../src/hours';
import { parseIssueFormBody } from '../src/issueBody';
import {
  cleanMultiline,
  cleanSingleLine,
  escapeMarkdown,
  extractImageLinks,
  normalizeUrl,
  parseCoordinatePair,
  slugify,
  toTitleText,
} from '../src/normalize';
import {
  resolveBookstoreRef,
  validateNewSubmission,
  validateSubmissionBody,
  validateUpdateSubmission,
} from '../src/validation';
import {
  emptySnapshot,
  fixedBookstore,
  makeSnapshot,
  newSubmissionInput,
  optionLabels,
  renderIssueBody,
  type IssueInput,
} from './fixtures';

function codes(issues: Array<{ code: string }>): string[] {
  return issues.map((issue) => issue.code);
}

function parseNew(overrides: IssueInput = {}) {
  const body = renderIssueBody('new-bookstore', newSubmissionInput(overrides));
  return validateNewSubmission(parseIssueFormBody(body));
}

function updateInput(
  text: Record<string, string>,
  options: Record<string, string[]>,
  omit: string[] = [],
): IssueInput {
  return { text, options, omit };
}

function validUpdateInput(
  overrides: Partial<{ text: Record<string, string>; options: Record<string, string[]> }> = {},
): IssueInput {
  return updateInput(
    {
      bookstore_name: '示例書店',
      bookstore_ref: 'https://vansman-bbs.github.io/hk-bookstore-atlas/bookstores/sample-bookshop',
      proposed_changes:
        'contact_phone: +852 3000 0000\nofficial_website: https://new-site.example.test/shop/',
      current_info: '網站及電話為舊資料',
      reason: '書店已更新聯絡方式',
      sources: '書店官方網站：https://new-site.example.test/contact',
      ...overrides.text,
    },
    {
      change_types: optionLabels('change_types', ['BASIC_INFO']),
      modified_fields: optionLabels('modified_fields', ['CONTACT_PHONE', 'OFFICIAL_WEBSITE']),
      verification: optionLabels('verification', ['OFFICIAL_WEBSITE']),
      ...overrides.options,
    },
  );
}

function parseUpdate(input: IssueInput, snapshot = makeSnapshot()) {
  return validateUpdateSubmission(
    parseIssueFormBody(renderIssueBody('update-bookstore', input)),
    snapshot,
  );
}

describe('issue form templates', () => {
  it('defines unique field ids and unique labels per template', () => {
    for (const spec of Object.values(FORM_TEMPLATES)) {
      expect(new Set(spec.fields.map((field) => field.id)).size).toBe(spec.fields.length);
      expect(new Set(spec.fields.map((field) => field.label)).size).toBe(spec.fields.length);
    }
  });

  it('uses the controlled 18 districts and 13 categories as option labels', () => {
    const districtLabels = FORM_TEMPLATES['new-bookstore'].fields.find((f) => f.id === 'district');
    expect(districtLabels?.kind).toBe('dropdown');
    expect(optionLabels('district', ['CENTRAL_AND_WESTERN'])).toEqual([
      '中西區（CENTRAL_AND_WESTERN）',
    ]);
    expect(optionLabels('categories', ['GENERAL', 'COMIC'])).toEqual([
      '綜合書店（GENERAL）',
      '漫畫店（COMIC）',
    ]);
  });
});

describe('issue form body parsing', () => {
  it('parses a rendered new-bookstore form body into fields and checkbox selections', () => {
    const body = renderIssueBody('new-bookstore', newSubmissionInput());
    const parsed = parseIssueFormBody(body);
    expect(parsed.template).toBe('new-bookstore');
    expect(parsed.fields.name_zh).toBe('田園書屋');
    expect(parsed.fields.notes).toBe('');
    expect(parsed.checkboxes.categories).toEqual([
      '獨立書店（INDEPENDENT）',
      '二手書店（SECOND_HAND）',
    ]);
    expect(parsed.checkboxes.verification).toHaveLength(2);
  });

  it('parses an update-bookstore form body and ignores unknown headings', () => {
    const body = `${renderIssueBody('update-bookstore', validUpdateInput())}\n### 其他使用者自行加入的標題\n\n忽略\n`;
    const parsed = parseIssueFormBody(body);
    expect(parsed.template).toBe('update-bookstore');
    expect(parsed.fields.bookstore_name).toBe('示例書店');
    expect(parsed.fields.proposed_changes).toContain('contact_phone');
    expect(parsed.fields.other).toBeUndefined();
  });

  it('returns template null for ordinary issues and for bodies with too few headings', () => {
    expect(
      parseIssueFormBody('Just a normal bug report\n\n### Steps\n\n1. do it').template,
    ).toBeNull();
    expect(
      parseIssueFormBody('### 信息來源\n\nfoo\n\n### 圖片附件\n\nbar\n\n### 補充說明\n\nbaz')
        .template,
    ).toBeNull();
  });

  it('treats _No response_ as empty and accepts both checked marks', () => {
    const body = renderIssueBody('new-bookstore', newSubmissionInput({ omit: ['notes'] }));
    const parsed = parseIssueFormBody(
      `${body}\n`.replace('- [X] 獨立書店（INDEPENDENT）', '- [x] 獨立書店（INDEPENDENT）'),
    );
    expect(parsed.fields.notes).toBe('');
    expect(parsed.checkboxes.categories).toContain('獨立書店（INDEPENDENT）');
  });

  it('handles CRLF line endings and a missing body', () => {
    const body = renderIssueBody('new-bookstore', newSubmissionInput()).replace(/\n/g, '\r\n');
    expect(parseIssueFormBody(body).fields.name_zh).toBe('田園書屋');
    expect(parseIssueFormBody('').template).toBeNull();
  });
});

describe('normalisation helpers', () => {
  it('applies Unicode NFKC, strips zero-width characters and trims whitespace', () => {
    expect(cleanSingleLine('\uFEFF　Ｔｅｓｔ　 書店\u200B  ')).toBe('Test 書店');
    expect(cleanMultiline('  line one  \n\n\n\nline two\t\n')).toBe('line one\n\nline two');
  });

  it('normalises URLs and rejects unsafe forms', () => {
    expect(normalizeUrl('HTTPS://Example.TEST/Path/?a=1#frag')).toEqual({
      ok: true,
      url: 'https://example.test/Path?a=1',
    });
    expect(normalizeUrl('https://example.test/')).toEqual({
      ok: true,
      url: 'https://example.test',
    });
    expect(normalizeUrl('javascript:alert(1)')).toEqual({ ok: false, reason: 'URL_SCHEME' });
    expect(normalizeUrl('https://user:pass@example.test/')).toEqual({
      ok: false,
      reason: 'URL_CREDENTIALS',
    });
    expect(normalizeUrl('not a url')).toEqual({ ok: false, reason: 'URL_SCHEME' });
    expect(normalizeUrl('https://localhost-no-dot')).toEqual({ ok: false, reason: 'URL_HOST' });
  });

  it('parses coordinates with bounds and rejects malformed pairs', () => {
    expect(parseCoordinatePair('22.2819, 114.1582')).toEqual({
      ok: true,
      latitude: 22.2819,
      longitude: 114.1582,
    });
    expect(parseCoordinatePair('２２．２８１９，１１４．１５８２')).toEqual({
      ok: true,
      latitude: 22.2819,
      longitude: 114.1582,
    });
    expect(parseCoordinatePair('51.5, -0.12')).toEqual({
      ok: false,
      reason: 'COORDINATES_OUT_OF_BOUNDS',
    });
    expect(parseCoordinatePair('22.28')).toEqual({ ok: false, reason: 'COORDINATES_FORMAT' });
    expect(parseCoordinatePair('22.28, 114.15, 1')).toEqual({
      ok: false,
      reason: 'COORDINATES_FORMAT',
    });
    expect(parseCoordinatePair('abc, def')).toEqual({ ok: false, reason: 'COORDINATES_FORMAT' });
  });

  it('slugifies to ASCII and neutralises shell metacharacters', () => {
    expect(slugify('The Sample Bookshop!')).toBe('the-sample-bookshop');
    expect(slugify('書店')).toBe('');
    expect(slugify('Bookshop; rm -rf / $(whoami)')).toBe('bookshop-rm-rf-whoami');
    expect(slugify('a'.repeat(200)).length).toBeLessThanOrEqual(72);
  });

  it('extracts image links as pending candidates and flags non-http markdown images', () => {
    const text = [
      '![storefront](https://github.com/user-attachments/assets/abc-123)',
      'https://cdn.example.test/photo.jpg',
      '![bad](javascript:alert(1))',
      'https://example.test/not-an-image',
    ].join('\n');
    const { links, invalid } = extractImageLinks(text);
    expect(links.map((link) => link.kind)).toEqual([
      'github_attachment',
      'direct_image',
      'other_url',
    ]);
    expect(links[0]?.host).toBe('github.com');
    expect(invalid).toEqual(['javascript:alert(1)']);
  });

  it('escapes untrusted markdown and strips title-breaking characters', () => {
    expect(escapeMarkdown('<img src=x onerror=alert(1)> [link](javascript:alert(1))')).toBe(
      '&lt;img src=x onerror=alert\\(1\\)&gt; \\[link\\]\\(javascript:alert\\(1\\)\\)',
    );
    expect(toTitleText('bad`title\nwith newline')).toBe('badtitle with newline');
  });
});

describe('opening hours parser', () => {
  it('parses weekly ranges, closed days and sorted rules', () => {
    const result = parseOpeningHoursText('星期一至五 10:00-19:00\n星期六 10:00-18:00\n星期日休息');
    expect(result.kind).toBe('rules');
    expect(result.errors).toEqual([]);
    expect(result.rules).toHaveLength(7);
    expect(result.rules[0]).toMatchObject({
      day_of_week: 1,
      opens_at: '10:00',
      closes_at: '19:00',
      is_closed: false,
    });
    expect(result.rules[5]).toMatchObject({
      day_of_week: 6,
      opens_at: '10:00',
      closes_at: '18:00',
    });
    expect(result.rules[6]).toMatchObject({ day_of_week: 7, is_closed: true, opens_at: null });
  });

  it('supports English day names, 24-hour stores, cross-midnight and multiple periods', () => {
    const english = parseOpeningHoursText('Mon-Fri 10:00-19:00; Sat 10:00-18:00; Sun closed');
    expect(english.rules).toHaveLength(7);
    expect(english.rules[0]?.day_of_week).toBe(1);

    const allDay = parseOpeningHoursText('每日 24小時');
    expect(allDay.rules).toHaveLength(7);
    expect(allDay.rules.every((rule) => rule.is_24_hours)).toBe(true);

    const crossMidnight = parseOpeningHoursText('星期五 22:00-02:00');
    expect(crossMidnight.rules[0]).toMatchObject({
      closes_next_day: true,
      opens_at: '22:00',
      closes_at: '02:00',
    });

    const multiple = parseOpeningHoursText('每日 10:00-14:00, 15:00-19:00');
    expect(multiple.kind).toBe('rules');
    expect(multiple.rules).toHaveLength(14);

    const untilMidnight = parseOpeningHoursText('星期六 12:00-24:00');
    expect(untilMidnight.rules[0]).toMatchObject({
      opens_at: '12:00',
      closes_at: '00:00',
      closes_next_day: true,
    });
  });

  it('accepts explicit unknown, Chinese ranges and empty input', () => {
    expect(parseOpeningHoursText('').kind).toBe('empty');
    expect(parseOpeningHoursText('未知').kind).toBe('unknown');
    expect(parseOpeningHoursText('不確定（有待確認）').kind).toBe('unknown');
    expect(parseOpeningHoursText('星期一至五 10:00-19:00').rules).toHaveLength(5);
    expect(
      parseOpeningHoursText('星期一、三、五 10:00-19:00').rules.map((r) => r.day_of_week),
    ).toEqual([1, 3, 5]);
  });

  it('rejects unparseable, conflicting and invalid time rules instead of guessing', () => {
    expect(parseOpeningHoursText('每天開門').errors.length).toBeGreaterThan(0);
    expect(parseOpeningHoursText('星期一 10:00-19:00\n星期一 休息').errors.length).toBeGreaterThan(
      0,
    );
    expect(parseOpeningHoursText('星期一 10:00-19:00, 18:00-21:00').errors.length).toBeGreaterThan(
      0,
    );
    expect(parseOpeningHoursText('星期一 25:00-26:00').errors.length).toBeGreaterThan(0);
    expect(parseOpeningHoursText('星期一 10:00-10:00').errors.length).toBeGreaterThan(0);
    expect(parseOpeningHoursText('星期八 10:00-19:00').errors.length).toBeGreaterThan(0);
    expect(parseOpeningHoursText('星期一至日 10:00-19:00').rules).toHaveLength(7);
  });

  it('keeps public-holiday notes as warnings and records that no structured rule was created', () => {
    const result = parseOpeningHoursText('星期一至五 10:00-19:00；公眾假期休息');
    expect(result.kind).toBe('rules');
    expect(result.rules).toHaveLength(5);
    expect(result.warnings.join(' ')).toContain('公眾假期');
  });
});

describe('new bookstore validation', () => {
  it('accepts a complete submission and normalises it', () => {
    const result = parseNew();
    expect(result.errors).toEqual([]);
    expect(result.valid).toBe(true);
    expect(result.normalized).toMatchObject({
      name_zh: '田園書屋',
      name_en: 'Garden Bookshop',
      name_original: '田園書店(舊名)',
      address: '香港中環皇后大道中 100 號 1 樓',
      district: 'CENTRAL_AND_WESTERN',
      categories: ['INDEPENDENT', 'SECOND_HAND'],
      latitude: 22.2819,
      longitude: 114.1582,
      official_website: 'https://garden-bookshop.example.test',
      social_links: ['https://www.instagram.com/gardenbookshop'],
      contact_phone: '+852 2123 4567',
      verification_methods: ['OFFICIAL_WEBSITE', 'FIELD_VISIT'],
      source_urls: ['https://garden-bookshop.example.test/about'],
    });
    expect(result.normalized?.opening_hours).toHaveLength(7);
  });

  it('reports every missing required field', () => {
    const body = renderIssueBody('new-bookstore', {
      text: {},
      options: {},
      omit: [],
    });
    const result = validateNewSubmission(parseIssueFormBody(body));
    expect(result.valid).toBe(false);
    const missing = result.errors
      .filter((issue) => issue.code === 'REQUIRED_FIELD')
      .map((issue) => issue.field);
    expect(missing).toEqual(
      expect.arrayContaining([
        'name_zh',
        'address',
        'district',
        'categories',
        'coordinates',
        'sources',
        'verification',
      ]),
    );
    expect(result.normalized).toBeNull();
  });

  it('rejects invalid URL, district, category, phone, coordinates and over-long text', () => {
    const result = parseNew({
      text: {
        official_website: 'javascript:alert(1)',
        social_links: 'not a link',
        contact_phone: 'call me maybe',
        coordinates: '51.5, -0.12',
        name_en: 'N'.repeat(130),
        district: 'TIN_SHU_WAI',
      },
      options: {
        categories: ['不存在類別'],
        verification: ['未知方式'],
      },
    });
    expect(result.valid).toBe(false);
    const found = codes(result.errors);
    expect(found).toEqual(
      expect.arrayContaining([
        'INVALID_URL',
        'INVALID_DISTRICT',
        'INVALID_CATEGORY',
        'INVALID_PHONE',
        'COORDINATES_OUT_OF_BOUNDS',
        'FIELD_TOO_LONG',
        'INVALID_OPTION',
      ]),
    );
  });

  it('normalises Unicode and whitespace without changing the name meaning', () => {
    const result = parseNew({
      text: { name_zh: '\u200B　Ｔｅｓｔ　書店　', address: '  香港　中環　1 號  ' },
    });
    expect(result.valid).toBe(true);
    expect(result.normalized?.name_zh).toBe('Test 書店');
    expect(result.normalized?.address).toBe('香港 中環 1 號');
  });

  it('accepts unknown opening hours and warns, but rejects malformed hours', () => {
    const unknown = parseNew({ text: { opening_hours: '未知' } });
    expect(unknown.valid).toBe(true);
    expect(unknown.normalized?.opening_hours).toEqual([]);
    expect(unknown.normalized?.opening_hours_raw).toBe('未知');
    expect(codes(unknown.warnings)).toContain('HOURS_UNKNOWN');

    const invalid = parseNew({ text: { opening_hours: '每天開門' } });
    expect(invalid.valid).toBe(false);
    expect(codes(invalid.errors)).toContain('INVALID_OPENING_HOURS');
  });

  it('treats image links strictly as pending, unverified attachments', () => {
    const result = parseNew({
      text: {
        images:
          '![front](https://github.com/user-attachments/assets/abc)\nhttps://cdn.example.test/shop.jpg',
      },
    });
    expect(result.valid).toBe(true);
    expect(result.normalized?.pending_images).toEqual([
      {
        url: 'https://github.com/user-attachments/assets/abc',
        kind: 'github_attachment',
        host: 'github.com',
      },
      { url: 'https://cdn.example.test/shop.jpg', kind: 'direct_image', host: 'cdn.example.test' },
    ]);
    expect(codes(result.warnings)).toContain('IMAGE_ATTACHMENT_EPHEMERAL');

    const bad = parseNew({ text: { images: '![x](javascript:alert(1))' } });
    expect(bad.valid).toBe(false);
    expect(codes(bad.errors)).toContain('IMAGE_LINK_INVALID');
  });

  it('treats script tags and markdown as literal data, never as markup or code', () => {
    const result = parseNew({
      text: {
        name_zh: '<script>alert(1)</script> 書店',
        description: '[click](javascript:alert(1)) $(rm -rf /) `id`',
      },
    });
    expect(result.valid).toBe(true);
    expect(result.normalized?.name_zh).toBe('<script>alert(1)</script> 書店');
    expect(result.normalized?.description).toBe('[click](javascript:alert(1)) $(rm -rf /) `id`');
  });
});

describe('update bookstore validation', () => {
  it('resolves targets by detail URL, UUID or slug', () => {
    const snapshot = makeSnapshot();
    expect(resolveBookstoreRef('sample-bookshop', snapshot)?.id).toBe(fixedBookstore().id);
    expect(resolveBookstoreRef(fixedBookstore().id, snapshot)?.slug).toBe('sample-bookshop');
    expect(
      resolveBookstoreRef(
        'https://vansman-bbs.github.io/hk-bookstore-atlas/bookstores/sample-bookshop?x=1',
        snapshot,
      )?.slug,
    ).toBe('sample-bookshop');
    expect(
      resolveBookstoreRef('https://evil.example/bookstores/sample-bookshop', snapshot)?.slug,
    ).toBe('sample-bookshop');
    expect(resolveBookstoreRef('missing', snapshot)).toBeNull();
  });

  it('accepts a structured update and keeps unrelated data for later building', () => {
    const result = parseUpdate(validUpdateInput());
    expect(result.errors).toEqual([]);
    expect(result.valid).toBe(true);
    expect(result.normalized?.target).toEqual({
      id: fixedBookstore().id,
      slug: 'sample-bookshop',
      name: '示例書店',
    });
    expect(result.normalized?.fields.contact_phone).toBe('+852 3000 0000');
    expect(result.normalized?.fields.official_website).toBe('https://new-site.example.test/shop');
    expect(result.normalized?.pending_images).toEqual([]);
  });

  it('reports a missing target and warns on name mismatch', () => {
    const missing = parseUpdate(
      validUpdateInput({ text: { bookstore_ref: 'https://x.test/bookstores/no-such-shop' } }),
    );
    expect(codes(missing.errors)).toContain('TARGET_NOT_FOUND');

    const mismatch = parseUpdate(validUpdateInput({ text: { bookstore_name: '完全不同的名字' } }));
    expect(mismatch.valid).toBe(true);
    expect(codes(mismatch.warnings)).toContain('TARGET_NAME_MISMATCH');

    const empty = parseUpdate(validUpdateInput(), emptySnapshot());
    expect(codes(empty.errors)).toContain('TARGET_NOT_FOUND');
  });

  it('rejects malformed lines, unknown keys, duplicates and undeclared fields', () => {
    const result = parseUpdate(
      validUpdateInput({
        text: {
          proposed_changes: [
            'not a key value line',
            'hack_field: value',
            'contact_phone: +852 3000 0000',
            'contact_phone: +852 3000 0001',
            'official_website: https://ok.example.test/',
            'description: 未在需要修改的欄位中勾選書店介紹',
          ].join('\n'),
        },
      }),
    );
    expect(result.valid).toBe(false);
    expect(codes(result.errors)).toEqual(
      expect.arrayContaining([
        'PROPOSED_CHANGE_FORMAT',
        'UNKNOWN_UPDATE_FIELD',
        'DUPLICATE_UPDATE_FIELD',
        'FIELD_NOT_DECLARED',
      ]),
    );

    const undeclared = parseUpdate(
      validUpdateInput({
        options: { modified_fields: optionLabels('modified_fields', ['OFFICIAL_WEBSITE']) },
      }),
    );
    expect(codes(undeclared.errors)).toContain('FIELD_NOT_DECLARED');
  });

  it('rejects value-level problems: bad status, bad URL, bad category, bad coordinates', () => {
    const result = parseUpdate(
      validUpdateInput({
        text: {
          proposed_changes: [
            'status: SUPER_OPEN',
            'official_website: ftp://bad',
            'categories: GENERAL, NOPE',
          ].join('\n'),
        },
        options: {
          change_types: optionLabels('change_types', ['BASIC_INFO', 'CATEGORIES_CHANGE']),
          modified_fields: optionLabels('modified_fields', [
            'STATUS',
            'OFFICIAL_WEBSITE',
            'CATEGORIES',
          ]),
        },
      }),
    );
    expect(result.valid).toBe(false);
    expect(codes(result.errors)).toEqual(
      expect.arrayContaining(['INVALID_STATUS', 'INVALID_URL', 'INVALID_CATEGORY']),
    );
  });

  it('requires change types and modified-field groups to match the structured changes', () => {
    const categoriesWithoutType = parseUpdate(
      validUpdateInput({
        text: { proposed_changes: 'categories: GENERAL' },
        options: {
          change_types: optionLabels('change_types', ['BASIC_INFO']),
          modified_fields: optionLabels('modified_fields', ['CATEGORIES']),
        },
      }),
    );
    expect(codes(categoriesWithoutType.errors)).toContain('CHANGE_TYPE_MISMATCH');

    const typeWithoutField = parseUpdate(
      validUpdateInput({
        text: { proposed_changes: 'contact_phone: +852 3000 0000' },
        options: {
          change_types: optionLabels('change_types', ['HOURS_CHANGE']),
          modified_fields: optionLabels('modified_fields', ['CONTACT_PHONE']),
        },
      }),
    );
    expect(codes(typeWithoutField.errors)).toContain('HOURS_CHANGE_REQUIRED');
  });

  it('rejects no-op updates and accepts clearing nullable fields with null', () => {
    const noChange = parseUpdate(
      validUpdateInput({
        text: { proposed_changes: 'contact_phone: +852 2000 0001' },
        options: { modified_fields: optionLabels('modified_fields', ['CONTACT_PHONE']) },
      }),
    );
    expect(codes(noChange.errors)).toContain('NO_CHANGES');

    const cleared = parseUpdate(
      validUpdateInput({
        text: { proposed_changes: 'official_website: null\ncontact_phone: +852 2000 0001' },
      }),
    );
    expect(cleared.valid).toBe(true);
    expect(cleared.normalized?.fields.official_website).toBeNull();
  });

  it('handles hours updates only for single-location bookstores', () => {
    const multi = parseUpdate(
      validUpdateInput({
        text: { proposed_changes: 'opening_hours: 星期一至五 11:00-20:00' },
        options: {
          change_types: optionLabels('change_types', ['HOURS_CHANGE']),
          modified_fields: optionLabels('modified_fields', ['OPENING_HOURS']),
        },
      }),
    );
    expect(codes(multi.errors)).toContain('HOURS_MULTI_LOCATION_UNSUPPORTED');

    const singleSnapshot = makeSnapshot([
      { ...fixedBookstore(), locations: [fixedBookstore().locations[0]!] },
    ]);
    const single = parseUpdate(
      validUpdateInput({
        text: { proposed_changes: 'opening_hours: 星期一至五 11:00-20:00' },
        options: {
          change_types: optionLabels('change_types', ['HOURS_CHANGE']),
          modified_fields: optionLabels('modified_fields', ['OPENING_HOURS']),
        },
      }),
      singleSnapshot,
    );
    expect(single.valid).toBe(true);
    expect(single.normalized?.fields.opening_hours).toHaveLength(5);

    const unknown = parseUpdate(
      validUpdateInput({
        text: { proposed_changes: 'opening_hours: 未知' },
        options: {
          change_types: optionLabels('change_types', ['HOURS_CHANGE']),
          modified_fields: optionLabels('modified_fields', ['OPENING_HOURS']),
        },
      }),
    );
    expect(codes(unknown.errors)).toContain('HOURS_UPDATE_UNKNOWN');
  });

  it('models closing and relocation without deleting history', () => {
    const closed = parseUpdate(
      validUpdateInput({
        text: { proposed_changes: '' },
        options: {
          change_types: optionLabels('change_types', ['CLOSE_LOCATION']),
          modified_fields: optionLabels('modified_fields', ['STATUS']),
        },
      }),
    );
    expect(closed.valid).toBe(true);
    expect(closed.normalized?.closing).toBe(true);

    const conflict = parseUpdate(
      validUpdateInput({
        text: { proposed_changes: 'status: OPEN' },
        options: {
          change_types: optionLabels('change_types', ['CLOSE_LOCATION']),
          modified_fields: optionLabels('modified_fields', ['STATUS']),
        },
      }),
    );
    expect(codes(conflict.errors)).toContain('CONFLICTING_CHANGES');

    const relocationIncomplete = parseUpdate(
      validUpdateInput({
        text: { proposed_changes: 'address_zh: 新地址' },
        options: {
          change_types: optionLabels('change_types', ['RELOCATION']),
          modified_fields: optionLabels('modified_fields', ['LOCATION']),
        },
      }),
    );
    expect(codes(relocationIncomplete.errors)).toContain('RELOCATION_DATA_INCOMPLETE');

    const relocation = parseUpdate(
      validUpdateInput({
        text: {
          proposed_changes:
            'address_zh: 香港中環新地址 9 號\ncoordinates: 22.2867, 114.1501\ndistrict: 中西區',
        },
        options: {
          change_types: optionLabels('change_types', ['RELOCATION']),
          modified_fields: optionLabels('modified_fields', ['LOCATION']),
        },
      }),
    );
    expect(relocation.valid).toBe(true);
    expect(relocation.normalized?.relocation).toBe(true);
    expect(relocation.normalized?.fields.primary_location).toMatchObject({
      district: 'CENTRAL_AND_WESTERN',
      address_zh: '香港中環新地址 9 號',
      latitude: 22.2867,
      longitude: 114.1501,
    });
  });

  it('adds a non-primary location only when complete and declared', () => {
    const complete = parseUpdate(
      validUpdateInput({
        text: {
          proposed_changes: [
            'new_district: SHA_TIN',
            'new_coordinates: 22.382, 114.188',
            'new_branch_name: 沙田新店',
            'new_address_zh: 香港沙田新街 3 號',
          ].join('\n'),
        },
        options: {
          change_types: optionLabels('change_types', ['ADD_LOCATION']),
          modified_fields: optionLabels('modified_fields', ['LOCATION']),
        },
      }),
    );
    expect(complete.valid).toBe(true);
    expect(complete.normalized?.new_location).toEqual({
      branch_name: '沙田新店',
      district: 'SHA_TIN',
      address_zh: '香港沙田新街 3 號',
      address_en: null,
      latitude: 22.382,
      longitude: 114.188,
    });

    const incomplete = parseUpdate(
      validUpdateInput({
        text: { proposed_changes: 'new_branch_name: 只有名字' },
        options: {
          change_types: optionLabels('change_types', ['ADD_LOCATION']),
          modified_fields: optionLabels('modified_fields', ['LOCATION']),
        },
      }),
    );
    expect(codes(incomplete.errors)).toContain('NEW_LOCATION_INCOMPLETE');

    const wrongType = parseUpdate(
      validUpdateInput({
        text: {
          proposed_changes:
            'new_district: SHA_TIN\nnew_coordinates: 22.382, 114.188\nnew_branch_name: 沙田新店',
        },
        options: {
          change_types: optionLabels('change_types', ['BASIC_INFO']),
          modified_fields: optionLabels('modified_fields', ['LOCATION']),
        },
      }),
    );
    expect(codes(wrongType.errors)).toContain('CHANGE_TYPE_MISMATCH');
  });

  it('supports image-only updates and requires image links when IMAGE_UPDATE is chosen', () => {
    const baseOptions = {
      change_types: optionLabels('change_types', ['IMAGE_UPDATE']),
      modified_fields: optionLabels('modified_fields', ['IMAGES']),
    };
    const imageOnly = parseUpdate(
      validUpdateInput({
        text: { proposed_changes: '', images: 'https://cdn.example.test/front.jpg' },
        options: baseOptions,
      }),
    );
    expect(imageOnly.valid).toBe(true);
    expect(imageOnly.normalized?.pending_images).toHaveLength(1);
    expect(imageOnly.normalized?.fields).toEqual({});

    const noImages = parseUpdate(
      validUpdateInput({ text: { proposed_changes: '', images: '' }, options: baseOptions }),
    );
    expect(codes(noImages.errors)).toContain('IMAGE_UPDATE_WITHOUT_LINKS');
  });

  it('validateSubmissionBody returns null for non-submission bodies', () => {
    expect(validateSubmissionBody('random issue text', makeSnapshot()).result).toBeNull();
  });
});
