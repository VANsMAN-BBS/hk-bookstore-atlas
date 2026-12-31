import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { parse } from 'yaml';
import { describe, expect, it } from 'vitest';
import {
  CATEGORY_OPTIONS,
  CHANGE_TYPE_OPTIONS,
  DISTRICT_OPTIONS,
  FORM_SPECS,
  MODIFIED_FIELD_OPTIONS,
  VERIFICATION_OPTIONS,
  type FormOptionSpec,
} from '@hkb/submissions';
import { CATEGORIES, DISTRICTS, SUBMISSION_LABEL_NAMES, SUBMISSION_LABELS } from '@hkb/shared';

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const templateDir = path.join(rootDir, '.github', 'ISSUE_TEMPLATE');

interface TemplateField {
  type?: string;
  id?: string;
  attributes?: {
    label?: string;
    description?: string;
    placeholder?: string;
    value?: string;
    options?: Array<string | { label?: string }>;
  };
  validations?: { required?: boolean };
}
interface IssueTemplate {
  name?: string;
  description?: string;
  title?: string;
  labels?: string[];
  body?: TemplateField[];
}
interface TemplateConfig {
  blank_issues_enabled?: boolean;
  contact_links?: Array<{ name?: string; url?: string; about?: string }>;
}

function loadYaml<T>(name: string): T {
  return parse(readFileSync(path.join(templateDir, name), 'utf8')) as T;
}

function optionLabels(attributes: TemplateField['attributes'] | undefined): string[] {
  const list = attributes?.options ?? [];
  return list.map((option) => (typeof option === 'string' ? option : (option.label ?? '')));
}

function expectOptions(
  field: TemplateField | undefined,
  expected: readonly FormOptionSpec[],
  label: string,
): void {
  expect(field, `${label} field should exist`).toBeDefined();
  expect(
    optionLabels(field!.attributes),
    `${label} options must match the shared dictionary`,
  ).toEqual(expected.map((option) => option.label));
}

describe('GitHub Issue Forms', () => {
  it('ship new-bookstore, update-bookstore and config templates', () => {
    const config = loadYaml<TemplateConfig>('config.yml');
    expect(config.blank_issues_enabled).toBe(true);
    expect((config.contact_links ?? []).length).toBeGreaterThanOrEqual(1);
    for (const link of config.contact_links ?? []) {
      expect(link.url).toMatch(/^https:\/\//);
      expect((link.about ?? '').length).toBeGreaterThan(0);
    }
    const configRaw = readFileSync(path.join(templateDir, 'config.yml'), 'utf8');
    expect(configRaw).not.toMatch(/blank_issues_enabled:\s*false/);
    expect(configRaw).toMatch(/blank_issues_enabled:\s*true/);
  });

  it('uses the full Stage 2 label taxonomy and no labels outside it', () => {
    expect(SUBMISSION_LABEL_NAMES).toHaveLength(10);
    expect(new Set(SUBMISSION_LABEL_NAMES).size).toBe(10);
    expect([...SUBMISSION_LABEL_NAMES].sort()).toEqual(
      [
        'duplicate:suspected',
        'review:approved',
        'review:needs-info',
        'review:pending',
        'review:rejected',
        'submission:new',
        'submission:update',
        'sync:pending',
        'validation:failed',
        'validation:passed',
      ].sort(),
    );
    for (const spec of FORM_SPECS) {
      const template = loadYaml<IssueTemplate>(spec.fileName);
      const labels = template.labels ?? [];
      expect(labels).toEqual([...spec.labels]);
      for (const label of labels) {
        expect(SUBMISSION_LABEL_NAMES as readonly string[]).toContain(label);
      }
    }
    expect(loadYaml<IssueTemplate>('new-bookstore.yml').labels).toEqual([
      SUBMISSION_LABELS.submissionNew,
      SUBMISSION_LABELS.reviewPending,
    ]);
    expect(loadYaml<IssueTemplate>('update-bookstore.yml').labels).toEqual([
      SUBMISSION_LABELS.submissionUpdate,
      SUBMISSION_LABELS.reviewPending,
    ]);
  });

  it('keeps template frontmatter aligned with the parser specification', () => {
    for (const spec of FORM_SPECS) {
      const template = loadYaml<IssueTemplate>(spec.fileName);
      expect(template.name).toBe(spec.name);
      expect(template.description).toBe(spec.description);
      expect(template.title).toBe(spec.titlePrefix);
      expect(template.labels).toEqual([...spec.labels]);
      const body = template.body ?? [];
      const formFields = body.filter((item) => item.type !== 'markdown');
      expect(formFields.map((field) => field.id)).toEqual(spec.fields.map((field) => field.id));
      expect(formFields.map((field) => field.attributes?.label)).toEqual(
        spec.fields.map((field) => field.label),
      );
      expect(formFields.map((field) => field.type)).toEqual(spec.fields.map((field) => field.kind));
      expect(formFields.map((field) => Boolean(field.validations?.required))).toEqual(
        spec.fields.map((field) => field.required),
      );
      for (const field of formFields) {
        expect(field.id, 'field id').toMatch(/^[a-z][a-z0-9_]*$/);
        expect(field.attributes?.label?.trim().length ?? 0).toBeGreaterThan(0);
        expect(
          field.attributes?.description?.trim().length ?? 0,
          `${field.id} description`,
        ).toBeGreaterThan(0);
      }
    }
  });

  it('uses the controlled 18 districts and 13 categories in the new-bookstore form', () => {
    const template = loadYaml<IssueTemplate>(FORM_SPECS[0]!.fileName);
    const fields = template.body ?? [];
    const district = fields.find((field) => field.id === 'district');
    expect(district?.type).toBe('dropdown');
    expectOptions(district, DISTRICT_OPTIONS, 'district');
    expect(optionLabels(district?.attributes)).toHaveLength(18);
    expect(optionLabels(district?.attributes)).toContain('中西區（CENTRAL_AND_WESTERN）');
    expect(optionLabels(district?.attributes)).toContain('離島區（ISLANDS）');
    expect(optionLabels(district?.attributes).join(' ')).not.toContain('TIN_SHU_WAI');

    const categories = fields.find((field) => field.id === 'categories');
    expect(categories?.type).toBe('checkboxes');
    expectOptions(categories, CATEGORY_OPTIONS, 'categories');
    expect(optionLabels(categories?.attributes)).toHaveLength(13);

    const verification = fields.find((field) => field.id === 'verification');
    expect(verification?.type).toBe('checkboxes');
    expectOptions(verification, VERIFICATION_OPTIONS, 'verification');

    // Every option label corresponds to exactly one controlled code.
    for (const [field, list] of [
      ['district', DISTRICT_OPTIONS],
      ['categories', CATEGORY_OPTIONS],
    ] as const) {
      const labels = optionLabels(fields.find((item) => item.id === field)?.attributes);
      expect(new Set(labels).size, `${field} labels must be unique`).toBe(list.length);
      for (const option of list) {
        expect(labels).toContain(option.label);
      }
    }
    expect(DISTRICTS).toHaveLength(18);
    expect(CATEGORIES).toHaveLength(13);
  });

  it('uses the controlled change types and modified-field groups in the update-bookstore form', () => {
    const template = loadYaml<IssueTemplate>(FORM_SPECS[1]!.fileName);
    const fields = template.body ?? [];
    expectOptions(
      fields.find((field) => field.id === 'change_types'),
      CHANGE_TYPE_OPTIONS,
      'change_types',
    );
    expectOptions(
      fields.find((field) => field.id === 'modified_fields'),
      MODIFIED_FIELD_OPTIONS,
      'modified_fields',
    );
    expect(optionLabels(fields.find((field) => field.id === 'change_types')?.attributes)).toEqual([
      '基礎信息修正',
      '地址變更',
      '營業時間變更',
      '經營類別變更',
      '門店搬遷',
      '新增門店',
      '門店關閉',
      '圖片更新',
      '書店介紹更新',
      '其他',
    ]);
    const byId = new Map(fields.map((field) => [field.id, field]));
    for (const requiredId of [
      'bookstore_name',
      'bookstore_ref',
      'change_types',
      'modified_fields',
      'reason',
      'sources',
    ]) {
      expect(byId.get(requiredId)?.validations?.required, `${requiredId} should be required`).toBe(
        true,
      );
    }
    for (const optionalId of ['current_info', 'proposed_changes', 'images', 'notes']) {
      expect(byId.get(optionalId)?.validations?.required, `${optionalId} should be optional`).toBe(
        false,
      );
    }
  });

  it('describes honest handling for unknown hours, images and pending review in the forms', () => {
    const newTemplate = loadYaml<IssueTemplate>('new-bookstore.yml');
    const newText = (newTemplate.body ?? [])
      .map(
        (field) =>
          `${field.attributes?.label ?? ''} ${field.attributes?.description ?? ''} ${field.attributes?.value ?? ''}`,
      )
      .join('\n');
    expect(newText).toContain('未知');
    expect(newText).toMatch(/待審核線索/);
    expect(newText).toMatch(/不代表已獲.*授權|不代表.*版權/);
    expect(newText).toContain('信息來源');
    expect(newText).toContain('信息核實方式');

    const updateTemplate = loadYaml<IssueTemplate>('update-bookstore.yml');
    const updateText = (updateTemplate.body ?? [])
      .map(
        (field) =>
          `${field.attributes?.label ?? ''} ${field.attributes?.description ?? ''} ${field.attributes?.value ?? ''}`,
      )
      .join('\n');
    expect(updateText).toContain('不會刪除');
    expect(updateText).toMatch(/待審核線索/);
    expect(updateText).toContain('欄位: 新值');
  });
});
