import { FORM_SPECS, type FormFieldSpec, type SubmissionTemplate } from './forms';

/**
 * Raw, untrusted data parsed from a GitHub Issue Form body. Values are kept as
 * submitted; Unicode normalisation and validation happen in later stages.
 */
export interface ParsedIssueForm {
  template: SubmissionTemplate | null;
  fields: Record<string, string>;
  checkboxes: Record<string, string[]>;
  matchedHeadings: number;
}

interface RawSection {
  heading: string;
  content: string;
}

const NO_RESPONSE = '_No response_';
const CHECKBOX_LINE = /^\s*[-*]\s+\[([ xX])\]\s+(.+?)\s*$/;

/**
 * GitHub renders an Issue Form as markdown sections: `### <field label>`
 * followed by the submitted value. Headings that are not part of the matched
 * template are ignored (for example text typed by the submitter).
 */
export function splitIssueSections(body: string): RawSection[] {
  const lines = (body ?? '').replace(/\r\n?/g, '\n').split('\n');
  const sections: RawSection[] = [];
  let current: { heading: string; lines: string[] } | null = null;
  for (const line of lines) {
    const heading = /^###\s+(.+?)\s*$/.exec(line);
    if (heading?.[1]) {
      if (current) {
        sections.push({ heading: current.heading, content: current.lines.join('\n').trim() });
      }
      current = { heading: heading[1].trim(), lines: [] };
    } else if (current) {
      current.lines.push(line);
    }
  }
  if (current) {
    sections.push({ heading: current.heading, content: current.lines.join('\n').trim() });
  }
  return sections;
}

function parseCheckboxSelection(raw: string): string[] {
  if (!raw || raw === NO_RESPONSE) {
    return [];
  }
  const selected: string[] = [];
  for (const line of raw.split('\n')) {
    const match = CHECKBOX_LINE.exec(line);
    if (!match) continue;
    const mark = match[1] ?? '';
    const label = (match[2] ?? '').trim();
    if ((mark === 'x' || mark === 'X') && label) {
      selected.push(label);
    }
  }
  return selected;
}

function findSection(sections: RawSection[], field: FormFieldSpec): RawSection | undefined {
  return sections.find((section) => section.heading === field.label);
}

export function parseIssueFormBody(body: string): ParsedIssueForm {
  const sections = splitIssueSections(body);
  let winner: { template: SubmissionTemplate; score: number } | null = null;
  for (const spec of FORM_SPECS) {
    const score = spec.fields.reduce(
      (total, field) =>
        total + (sections.some((section) => section.heading === field.label) ? 1 : 0),
      0,
    );
    if (!winner || score > winner.score) {
      winner = { template: spec.template, score };
    }
  }
  if (!winner || winner.score < 4) {
    return { template: null, fields: {}, checkboxes: {}, matchedHeadings: winner?.score ?? 0 };
  }
  const spec = FORM_SPECS.find((item) => item.template === winner.template);
  if (!spec) {
    return { template: null, fields: {}, checkboxes: {}, matchedHeadings: 0 };
  }

  const fields: Record<string, string> = {};
  const checkboxes: Record<string, string[]> = {};
  for (const field of spec.fields) {
    const section = findSection(sections, field);
    if (field.kind === 'checkboxes') {
      checkboxes[field.id] = section ? parseCheckboxSelection(section.content) : [];
    } else {
      const value = section?.content ?? '';
      fields[field.id] = value === NO_RESPONSE ? '' : value;
    }
  }
  return { template: spec.template, fields, checkboxes, matchedHeadings: winner.score };
}
