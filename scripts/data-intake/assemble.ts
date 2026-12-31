import { createHash } from 'node:crypto';
import {
  bigramDice,
  detectUrls,
  DISTRICT_LABEL_BY_CODE,
  extractAddressFromText,
  isLikelyNonBookstore,
  normalizeLatinKey,
  normalizeOperatingStatusFromText,
  normalizeZhKey,
  parseNameFeatures,
  resolveDistrict,
  toTraditional,
  traditionalizeDistrictCode,
} from './normalize';
import type { ExtractedSourceData } from './extract';
import type {
  DuplicateReviewRow,
  DuplicateStatus,
  IntakeChangeRow,
  IntakeDataset,
  IntakeMasterRow,
  IntakeSourceRow,
  OperatingStatus,
  RawRecord,
  SourceFileInventoryRow,
  SubmissionQueueRow,
} from './types';

const CURATED_ALIAS_GROUPS: string[][] = [
  ['香港文學生活館', 'The House of Hong Kong Literature'],
  ['HKU Press Bookshop', '香港大學出版社書店'],
  ['中大小書店', '中文大學出版社書店'],
  ['田園書店', '田園書屋'],
];

const RELATED_PAIRS: Array<[string, string, string]> = [
  ['富德樓', '藝鵠書店', '同址租戶（富德樓內的書店／空間），不是同一實體'],
  ['富德樓', '一坪半', '同址租戶（富德樓內的書店／空間），不是同一實體'],
  ['富德樓', 'TBC', '同址租戶（富德樓內的書店／空間），不是同一實體'],
  ['梅窩好老土', 'vibe', '同一段描述提及；梅窩好老土不是書店，vibe 歸屬未確認'],
  [
    '突破書廊',
    'Breakthrough Youth Village',
    '名稱相近且來源註明「突破書廊？」，關聯待人工確認，不自動合併',
  ],
];

class UnionFind {
  private parent: number[];
  constructor(size: number) {
    this.parent = Array.from({ length: size }, (_, index) => index);
  }
  find(x: number): number {
    let root = x;
    while (this.parent[root] !== root) root = this.parent[root]!;
    while (this.parent[x] !== root) {
      const next = this.parent[x]!;
      this.parent[x] = root;
      x = next;
    }
    return root;
  }
  union(a: number, b: number): void {
    const ra = this.find(a);
    const rb = this.find(b);
    if (ra === rb) return;
    if (ra < rb) this.parent[rb] = ra;
    else this.parent[ra] = rb;
  }
}

interface RawInternal extends RawRecord {
  strongKeys: string[];
  aliasKeys: string[];
}

export interface PairCandidate {
  a: number;
  b: number;
  reason: string;
  score: number;
  status: DuplicateStatus;
}

function shaShort(value: string, length = 6): string {
  return createHash('sha256').update(value).digest('hex').slice(0, length);
}

function slugifyEnglish(value: string): string {
  return value
    .normalize('NFKD')
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
}

function cleanDisplayZh(raw: RawRecord): { zh: string; en: string } {
  const rawDisplay = raw.name_override ?? raw.original_name;
  const display = toTraditional(rawDisplay);
  const hasCjk = /[\u3400-\u9fff]/.test(display);
  const hasRealLatin = /[A-Za-z]{2,}/.test(display);
  const features = raw.features;
  let zh = '';
  if (hasCjk) {
    zh = hasRealLatin && features.zhRuns.length > 0 ? features.zhRuns[0]! : display;
  }
  let en = '';
  if (!hasCjk) en = display.replace(/\s+/g, ' ').trim();
  else if (hasRealLatin) en = features.enFull;
  return { zh, en };
}

function buildStrongKeys(raw: RawRecord): string[] {
  const features = raw.features;
  const keys: string[] = [];
  if (features.zhCore.length >= 2) keys.push(`zh:${normalizeZhKey(features.zhCore)}`);
  if (features.enFull) {
    const en = normalizeLatinKey(features.enFull);
    if (en.length >= 3) keys.push(`en:${en}`);
  }
  return [...new Set(keys)];
}

function matchRawByKey(raw: RawInternal, alias: string): boolean {
  const normalized = alias.match(/[\u3400-\u9fff]/)
    ? `zh:${normalizeZhKey(alias)}`
    : `en:${normalizeLatinKey(alias)}`;
  if (raw.strongKeys.includes(normalized)) return true;
  const plain = normalizeZhKey(alias);
  if (plain && raw.features.zhCore && normalizeZhKey(raw.features.zhCore) === plain) return true;
  const latin = normalizeLatinKey(alias);
  if (latin && raw.features.enFull && normalizeLatinKey(raw.features.enFull) === latin) return true;
  return false;
}

function regionOfRaw(raw: RawRecord): string | null {
  return raw.district ?? resolveDistrict(raw.region_text) ?? null;
}

function clusterRegions(raws: RawInternal[], indices: number[]): string[] {
  return [
    ...new Set(
      indices
        .map((index) => regionOfRaw(raws[index]!))
        .filter((region): region is string => Boolean(region)),
    ),
  ];
}

function combineNameScore(a: RawInternal, b: RawInternal): { score: number; reason: string } {
  let best = { score: 0, reason: '' };
  const aZh = normalizeZhKey(a.features.zhCore);
  const bZh = normalizeZhKey(b.features.zhCore);
  if (aZh && bZh) {
    if (aZh === bZh) best = { score: 1, reason: 'normalized_zh_name_exact' };
    else if ((aZh.includes(bZh) || bZh.includes(aZh)) && Math.min(aZh.length, bZh.length) >= 2) {
      best = { score: 0.86, reason: 'zh_name_containment' };
    } else {
      let prefix = 0;
      while (prefix < aZh.length && prefix < bZh.length && aZh[prefix] === bZh[prefix]) prefix += 1;
      const dice = bigramDice(aZh, bZh);
      if (prefix >= 3) best = { score: Math.max(dice, 0.74), reason: `zh_prefix_${prefix}` };
      else if (dice >= 0.62) best = { score: dice, reason: 'zh_bigram_similarity' };
    }
  }
  const aEn = normalizeLatinKey(a.features.enFull);
  const bEn = normalizeLatinKey(b.features.enFull);
  if (aEn && bEn) {
    if (aEn === bEn) {
      if (best.score < 1) best = { score: 1, reason: 'normalized_en_name_exact' };
    } else if (Math.min(aEn.length, bEn.length) >= 4 && (aEn.includes(bEn) || bEn.includes(aEn))) {
      if (best.score < 0.86) best = { score: 0.86, reason: 'en_name_containment' };
    }
  }
  const aTokens = new Set(a.features.enTokens);
  const bTokens = new Set(b.features.enTokens);
  const shared = [...aTokens].filter((token) => bTokens.has(token) && token.length >= 3);
  if (shared.length > 0) {
    const smaller = Math.min(aTokens.size, bTokens.size);
    const tokenScore = shared.length >= 2 ? 0.82 : smaller === 1 ? 0.74 : 0.68;
    if (tokenScore > best.score) {
      best = { score: tokenScore, reason: `en_shared_token:${shared.join('+')}` };
    }
  }
  return best;
}

function conflictFieldsForRawGroup(raws: RawInternal[]): string[] {
  const conflicts: string[] = [];
  const statuses = new Set(
    raws
      .map((raw) => raw.status_hint || 'UNKNOWN')
      .filter((status) => status && status !== 'UNKNOWN'),
  );
  if (statuses.size > 1) conflicts.push('operating_status');
  const districts = new Set(
    raws.map((raw) => regionOfRaw(raw)).filter((district): district is string => Boolean(district)),
  );
  if (districts.size > 1) conflicts.push('district');
  const addresses = new Set(
    raws
      .map((raw) => raw.original_address?.trim())
      .filter((address): address is string => Boolean(address))
      .map((address) => address.replace(/\s+/g, '')),
  );
  if (addresses.size > 1) conflicts.push('address');
  const hours = new Set(
    raws
      .map((raw) => raw.original_hours?.trim())
      .filter((hour): hour is string => Boolean(hour))
      .map((hour) => hour.replace(/\s+/g, '')),
  );
  if (hours.size > 1) conflicts.push('business_hours');
  return conflicts;
}

function uniqueJoin(
  values: Array<string | null | undefined>,
  separator = ' ｜ ',
  maxItems = 0,
): string {
  const list = [
    ...new Set(
      values.map((value) => value?.trim()).filter((value): value is string => Boolean(value)),
    ),
  ];
  const clipped = maxItems > 0 ? list.slice(0, maxItems) : list;
  return clipped.join(separator);
}

export function assembleIntakeDataset(
  sourceRootLabel: string,
  extracted: ExtractedSourceData,
  now: Date = new Date(),
): IntakeDataset {
  const fileCounters = new Map<string, number>();
  const raws: RawInternal[] = extracted.records.map((input, index) => {
    const seq = (fileCounters.get(input.source_file_id) ?? 0) + 1;
    fileCounters.set(input.source_file_id, seq);
    const nameForFeatures = input.name_override ?? input.original_name;
    const features = parseNameFeatures(nameForFeatures);
    const status = normalizeOperatingStatusFromText(
      `${input.original_description ?? ''} ${input.status_hint ?? ''}`,
      input.source_type,
    );
    const statusHint: OperatingStatus =
      input.status_hint && input.status_hint !== 'UNKNOWN' ? input.status_hint : status.status;
    const raw: RawInternal = {
      ...input,
      rowIndex: index,
      raw_id: `${input.source_file_id}-R${String(seq).padStart(2, '0')}`,
      features,
      status_hint: statusHint,
      status_note: input.notes?.includes('status') ? input.notes : status.note,
      strongKeys: [],
      aliasKeys: [],
    };
    raw.strongKeys = buildStrongKeys(raw);
    if (input.source_type === 'personal_text') {
      raw.source_file = input.source_file;
    }
    return raw;
  });

  // Attach curated alias keys to matching records.
  CURATED_ALIAS_GROUPS.forEach((group, aliasIndex) => {
    const key = `alias:${aliasIndex}`;
    raws.forEach((raw) => {
      if (group.some((alias) => matchRawByKey(raw, alias))) raw.aliasKeys.push(key);
    });
  });

  const uf = new UnionFind(raws.length);
  const pairs: PairCandidate[] = [];
  const seenPairKeys = new Set<string>();
  const addPair = (
    a: number,
    b: number,
    reason: string,
    score: number,
    status: DuplicateStatus,
  ): void => {
    if (a === b) return;
    const lo = Math.min(a, b);
    const hi = Math.max(a, b);
    const key = `${lo}:${hi}`;
    if (seenPairKeys.has(key)) return;
    seenPairKeys.add(key);
    pairs.push({ a: lo, b: hi, reason, score: Math.round(score * 100) / 100, status });
  };

  // 1) Group by strong keys (name) with region-aware branch handling.
  const keyGroups = new Map<string, number[]>();
  raws.forEach((raw, index) => {
    for (const key of [...raw.strongKeys, ...raw.aliasKeys]) {
      const list = keyGroups.get(key) ?? [];
      list.push(index);
      keyGroups.set(key, list);
    }
  });
  for (const [key, indices] of keyGroups) {
    if (indices.length < 2) continue;
    const explicit = clusterRegions(raws, indices);
    const hasUnknownRegion = indices.some((index) => !regionOfRaw(raws[index]!));
    const isAliasKey = key.startsWith('alias:');
    // A regionless record with the same name as a known-region record is
    // ambiguous (could be a branch or an unsourced duplicate) and must stay
    // separate for human review instead of being silently merged.
    if (explicit.length === 0 || (explicit.length === 1 && !hasUnknownRegion)) {
      for (let i = 1; i < indices.length; i += 1) uf.union(indices[0]!, indices[i]!);
      for (let i = 0; i < indices.length; i += 1) {
        for (let j = i + 1; j < indices.length; j += 1) {
          addPair(
            indices[i]!,
            indices[j]!,
            isAliasKey ? 'curated_alias_hint' : `${key.split(':')[0]}_name_exact`,
            1,
            'LIKELY_DUPLICATE',
          );
        }
      }
    } else {
      const byRegion = new Map<string, number[]>();
      const unknown: number[] = [];
      for (const index of indices) {
        const region = regionOfRaw(raws[index]!);
        if (!region) unknown.push(index);
        else {
          const list = byRegion.get(region) ?? [];
          list.push(index);
          byRegion.set(region, list);
        }
      }
      for (const list of byRegion.values()) {
        for (let i = 1; i < list.length; i += 1) uf.union(list[0]!, list[i]!);
        for (let i = 0; i < list.length; i += 1) {
          for (let j = i + 1; j < list.length; j += 1) {
            addPair(
              list[i]!,
              list[j]!,
              isAliasKey ? 'curated_alias_hint' : `${key.split(':')[0]}_name_exact_same_region`,
              1,
              'LIKELY_DUPLICATE',
            );
          }
        }
      }
      const regionGroups = [...byRegion.entries()];
      for (let i = 0; i < regionGroups.length; i += 1) {
        for (let j = i + 1; j < regionGroups.length; j += 1) {
          for (const a of regionGroups[i]![1]) {
            for (const b of regionGroups[j]![1]) {
              addPair(
                a,
                b,
                `same_{key}_name_different_district:${regionGroups[i]![0]} vs ${regionGroups[j]![0]}`,
                0.95,
                'DISTINCT_BRANCH',
              );
            }
          }
        }
      }
      for (const a of unknown) {
        for (const [region, list] of regionGroups) {
          for (const b of list) {
            addPair(
              a,
              b,
              `same_name_without_district_ambiguous_branch:${region}`,
              0.8,
              'UNRESOLVED',
            );
          }
        }
      }
    }
  }

  // 2) Fuzzy matching across different names (compatible regions only).
  let merged = true;
  while (merged) {
    merged = false;
    const roots = new Map<number, number[]>();
    raws.forEach((_, index) => {
      const root = uf.find(index);
      const list = roots.get(root) ?? [];
      list.push(index);
      roots.set(root, list);
    });
    const components = [...roots.entries()];
    outer: for (let i = 0; i < components.length; i += 1) {
      for (let j = i + 1; j < components.length; j += 1) {
        const aIndices = components[i]![1];
        const bIndices = components[j]![1];
        const regionsA = clusterRegions(raws, aIndices);
        const regionsB = clusterRegions(raws, bIndices);
        let best: { score: number; reason: string; a: number; b: number } = {
          score: 0,
          reason: '',
          a: aIndices[0]!,
          b: bIndices[0]!,
        };
        for (const ai of aIndices) {
          for (const bi of bIndices) {
            const score = combineNameScore(raws[ai]!, raws[bi]!);
            if (score.score > best.score) best = { ...score, a: ai, b: bi };
          }
        }
        if (best.score < 0.68) continue;
        // Exact-name leftovers were deliberately kept apart in step 1 (for
        // example an ambiguous regionless branch or different districts).
        // Fuzzy merging must not undo that decision.
        if (best.reason.includes('exact')) continue;
        const explicitA = regionsA[0] ?? null;
        const explicitB = regionsB[0] ?? null;
        if (regionsA.length > 1 || regionsB.length > 1) continue;
        if (explicitA && explicitB && explicitA !== explicitB) {
          if (best.score >= 0.74) {
            addPair(
              best.a,
              best.b,
              `${best.reason}_different_district`,
              best.score,
              'DISTINCT_BRANCH',
            );
          }
          continue;
        }
        uf.union(aIndices[0]!, bIndices[0]!);
        addPair(best.a, best.b, `${best.reason}_fuzzy`, best.score, 'LIKELY_DUPLICATE');
        merged = true;
        break outer;
      }
    }
  }

  // 3) Related-entity pairs (never merged).
  for (const [nameA, nameB, reason] of RELATED_PAIRS) {
    const matchesA = raws
      .map((raw, index) => ({ raw, index }))
      .filter(({ raw }) => matchRawByKey(raw, nameA));
    const matchesB = raws
      .map((raw, index) => ({ raw, index }))
      .filter(({ raw }) => matchRawByKey(raw, nameB));
    for (const a of matchesA) {
      for (const b of matchesB) {
        if (uf.find(a.index) === uf.find(b.index)) continue;
        addPair(a.index, b.index, `related_entity:${reason}`, 0.4, 'RELATED_ENTITY');
      }
    }
  }

  const clusterMap = new Map<number, number[]>();
  raws.forEach((_, index) => {
    const root = uf.find(index);
    const list = clusterMap.get(root) ?? [];
    list.push(index);
    clusterMap.set(root, list);
  });
  const clusters = [...clusterMap.values()].map((indices) => indices.sort((a, b) => a - b));
  clusters.sort((a, b) => {
    const na = raws[a[0]!]!.features.zhCore || raws[a[0]!]!.features.enFull || raws[a[0]!]!.raw_id;
    const nb = raws[b[0]!]!.features.zhCore || raws[b[0]!]!.features.enFull || raws[b[0]!]!.raw_id;
    return (
      na.localeCompare(nb, 'zh-Hant') || raws[a[0]!]!.raw_id.localeCompare(raws[b[0]!]!.raw_id)
    );
  });

  const rawToCluster = new Map<number, number>();
  clusters.forEach((indices, clusterIndex) =>
    indices.forEach((index) => rawToCluster.set(index, clusterIndex)),
  );

  // Conflicts per cluster from raw evidence.
  const clusterConflicts = new Map<number, string[]>();
  clusters.forEach((indices, clusterIndex) => {
    const conflicts = conflictFieldsForRawGroup(indices.map((index) => raws[index]!));
    if (conflicts.length > 0) clusterConflicts.set(clusterIndex, conflicts);
  });

  // Update pair statuses for conflicts inside merged clusters.
  for (const pair of pairs) {
    if (
      rawToCluster.get(pair.a) === rawToCluster.get(pair.b) &&
      pair.status === 'LIKELY_DUPLICATE'
    ) {
      const conflicts = clusterConflicts.get(rawToCluster.get(pair.a)!) ?? [];
      if (conflicts.length > 0) pair.status = 'UNRESOLVED';
    }
  }

  // Master ID assignment is deterministic by first raw source order.
  const masterRows: IntakeMasterRow[] = [];
  const intakeByCluster = new Map<number, string>();
  const clusterByIntake = new Map<string, number>();
  clusters.forEach((_, index) => {
    const intakeId = `HKBA-${String(index + 1).padStart(6, '0')}`;
    intakeByCluster.set(index, intakeId);
    clusterByIntake.set(intakeId, index);
  });

  // Detect branch groups by shared normalized name key across multiple clusters.
  const branchGroupByKey = new Map<string, number[]>();
  clusters.forEach((indices, clusterIndex) => {
    const raw = raws[indices[0]!]!;
    const key = raw.features.zhCore
      ? `zh:${normalizeZhKey(raw.features.zhCore)}`
      : raw.features.enFull
        ? `en:${normalizeLatinKey(raw.features.enFull)}`
        : '';
    if (!key) return;
    const list = branchGroupByKey.get(key) ?? [];
    list.push(clusterIndex);
    branchGroupByKey.set(key, list);
  });
  const branchGroupKeys = new Map<number, string>();
  for (const [key, list] of branchGroupByKey) {
    const regions = new Set(
      list.flatMap((clusterIndex) =>
        clusterRegions(raws, clusters[clusterIndex]!).filter((region) => Boolean(region)),
      ),
    );
    if (list.length > 1 && regions.size > 1) {
      for (const clusterIndex of list) branchGroupKeys.set(clusterIndex, key);
    }
  }

  const masterIntakeByCluster = new Map<number, string>();
  clusters.forEach((indices, clusterIndex) => {
    const clusterRaws = indices.map((index) => raws[index]!);
    const first = clusterRaws[0]!;
    const intakeId = intakeByCluster.get(clusterIndex)!;
    masterIntakeByCluster.set(clusterIndex, intakeId);
    const displayNames = clusterRaws.map((raw) => cleanDisplayZh(raw));
    const screenshotNames = clusterRaws
      .map((raw, i) => ({ raw, names: displayNames[i]! }))
      .filter(({ raw }) => raw.source_type === 'image_screenshot');
    const zhCandidates = displayNames.map((names) => names.zh).filter(Boolean);
    const enCandidates = displayNames.map((names) => names.en).filter(Boolean);
    const orderedZh = [
      ...screenshotNames.map(({ names }) => names.zh).filter(Boolean),
      ...zhCandidates,
    ];
    const orderedEn = [
      ...screenshotNames.map(({ names }) => names.en).filter(Boolean),
      ...enCandidates,
    ];
    const nameZh = orderedZh.find(Boolean) ?? '';
    const nameEn = [...new Set(orderedEn)].sort((a, b) => b.length - a.length)[0] ?? '';

    const regions = clusterRegions(raws, indices);
    const district = regions.length === 1 ? regions[0]! : '';
    const addresses = [
      ...new Set(
        clusterRaws
          .map((raw) => raw.original_address?.trim())
          .filter((value): value is string => Boolean(value)),
      ),
    ];
    const websites = clusterRaws.flatMap(
      (raw) => detectUrls(`${raw.original_description ?? ''} ${raw.original_name}`).websites,
    );
    const socials = clusterRaws.flatMap(
      (raw) => detectUrls(`${raw.original_description ?? ''} ${raw.original_name}`).social,
    );
    const instagram = socials.filter((url) => /instagram/i.test(url));
    const facebook = socials.filter((url) => /facebook|fb\.com/i.test(url));
    const statuses = [
      ...new Set(
        clusterRaws
          .map((raw) => raw.status_hint || 'UNKNOWN')
          .filter((status) => status !== 'UNKNOWN'),
      ),
    ];
    const conflicts = clusterConflicts.get(clusterIndex) ?? [];
    const conflictFields = new Set(conflicts);
    const operatingStatus =
      statuses.length === 1 && !conflictFields.has('operating_status')
        ? statuses[0]!
        : statuses.length === 0
          ? 'UNKNOWN'
          : 'UNKNOWN';
    const hours = uniqueJoin(
      clusterRaws.map((raw) => raw.original_hours),
      ' ｜ ',
    );
    const descriptions = uniqueJoin(
      clusterRaws
        .filter((raw) => raw.source_type !== 'image_screenshot')
        .map((raw) => raw.original_description),
      ' ｜ ',
    );
    const screenshotDescriptions = uniqueJoin(
      clusterRaws
        .filter((raw) => raw.source_type === 'image_screenshot')
        .map((raw) => raw.original_description),
      ' ｜ ',
    );
    const description =
      descriptions ||
      screenshotDescriptions
        .replace(/[^；;]*（截圖推讀[^）]*）[；;]?/g, '')
        .replace(/^[；;]+|[；;]+$/g, '') ||
      '';
    const categories = [...new Set(clusterRaws.flatMap((raw) => raw.category_hints ?? []))].sort();
    const entityHints = clusterRaws
      .map((raw) => raw.entity_hint)
      .filter((hint): hint is string => Boolean(hint));
    const allNonBook = clusterRaws.every((raw) =>
      isLikelyNonBookstore(raw.features.displayRaw, raw.original_description ?? '', raw.bucket),
    );
    let entityType = '書店（待分類）';
    if (allNonBook) entityType = '相關場所（非書店）';
    else if (entityHints.some((hint) => /出版社/.test(hint))) entityType = '出版社書店';
    else if (entityHints.some((hint) => /連鎖/.test(hint))) entityType = '連鎖書店';
    else if (entityHints.some((hint) => /獨立舊書店/.test(hint))) entityType = '獨立舊書店';
    else if (entityHints.some((hint) => /獨立新書店/.test(hint))) entityType = '獨立新書店';
    else if (entityHints.some((hint) => /舊書|二手/.test(hint))) entityType = '二手書店';
    else if (entityHints.some((hint) => /獨立/.test(hint))) entityType = '獨立書店';
    else if (entityHints.some((hint) => /書店/.test(hint))) entityType = '書店（待分類）';

    let branchName = '';
    let brandId = '';
    const branchKey = branchGroupKeys.get(clusterIndex);
    if (branchKey) {
      brandId = `HKBA-BRAND-${shaShort(branchKey)}`;
      const rawRegionLabel = clusterRaws.find((raw) => raw.region_text)?.region_text ?? '';
      const shortRegionLabel = toTraditional(rawRegionLabel).replace(/區$/, '');
      branchName = shortRegionLabel ? `${shortRegionLabel}店` : '';
      if (entityType !== '相關場所（非書店）') entityType = '連鎖分店';
    } else if (['連鎖書店', '出版社書店'].includes(entityType)) {
      const key = first.features.zhCore || first.features.enFull || first.features.displayRaw;
      brandId = `HKBA-BRAND-${shaShort(key)}`;
    }

    const aliases = uniqueJoin(
      clusterRaws.flatMap((raw) => [
        raw.raw_name && raw.raw_name !== nameZh && raw.raw_name !== nameEn
          ? toTraditional(raw.raw_name)
          : '',
        raw.original_name && raw.original_name !== nameZh && raw.original_name !== nameEn
          ? toTraditional(raw.original_name)
          : '',
        ...cleanAliasNames(raw),
      ]),
      ' ｜ ',
    )
      .replaceAll(nameZh, '')
      .split('｜')
      .map((value) => value.trim())
      .filter((value) => value && value !== nameEn)
      .filter((value, index, array) => array.indexOf(value) === index)
      .join(' ｜ ');

    const relatedPairStatuses = pairs
      .filter(
        (pair) =>
          rawToCluster.get(pair.a) === clusterIndex || rawToCluster.get(pair.b) === clusterIndex,
      )
      .map((pair) => pair.status);
    const pairStatuses = pairs
      .filter(
        (pair) =>
          rawToCluster.get(pair.a) === clusterIndex && rawToCluster.get(pair.b) === clusterIndex,
      )
      .map((pair) => pair.status);
    let duplicateStatus: DuplicateStatus = 'UNREVIEWED';
    if (conflicts.length > 0 || relatedPairStatuses.includes('UNRESOLVED')) {
      duplicateStatus = 'UNRESOLVED';
    } else if (pairStatuses.includes('LIKELY_DUPLICATE')) {
      duplicateStatus = 'LIKELY_DUPLICATE';
    } else if (relatedPairStatuses.includes('DISTINCT_BRANCH')) {
      duplicateStatus = 'DISTINCT_BRANCH';
    } else if (relatedPairStatuses.includes('RELATED_ENTITY')) {
      duplicateStatus = 'RELATED_ENTITY';
    }

    const slug = slugifyEnglish(nameEn || '') || 'bookstore';
    const imageFolder = `${intakeId}__${slug}`;
    const conflictText = conflicts.length
      ? `衝突欄位：${conflicts.join(', ')}（保留各來源，待人工裁決）`
      : '';
    const screenshotCaveat = clusterRaws.some((raw) => raw.source_type === 'image_screenshot')
      ? '包含截圖人工轉錄（營業時間跨欄為推讀）'
      : '';
    const conflictNotes = conflicts.length
      ? conflicts.map((field) => {
          if (field === 'address') return `地址衝突：${addresses.join(' ｜ ')}`;
          if (field === 'operating_status')
            return `營業狀態衝突：${[
              ...new Set(clusterRaws.map((raw) => raw.status_hint || 'UNKNOWN')),
            ].join(' ｜ ')}`;
          return `欄位衝突：${field}`;
        })
      : [];
    const star = clusterRaws.some((raw) => raw.star);
    const notes = [
      conflictText,
      ...conflictNotes,
      star ? '截圖標記 ★' : '',
      screenshotCaveat,
      duplicateStatus === 'LIKELY_DUPLICATE' ? '自動去重候選合併，尚未人工確認' : '',
      ...uniqueList(clusterRaws.map((raw) => raw.notes)).slice(0, 3),
    ]
      .filter(Boolean)
      .join('；');

    masterRows.push({
      intake_id: intakeId,
      bookstore_id: '',
      brand_id: brandId,
      name_zh: nameZh,
      name_en: nameEn,
      aliases,
      district,
      address: addresses.length === 0 ? '' : addresses.join(' ｜ '),
      latitude: '',
      longitude: '',
      phone: '',
      website: uniqueJoin(websites, ' ｜ '),
      instagram: uniqueJoin(instagram, ' ｜ '),
      facebook: uniqueJoin(facebook, ' ｜ '),
      category: categories.join(', '),
      description,
      specialties: '',
      branch_name: branchName,
      operating_status: operatingStatus,
      business_hours: hours,
      entity_type: entityType,
      verification_status: 'UNVERIFIED',
      duplicate_status: duplicateStatus,
      image_folder: imageFolder,
      source_count: clusterRaws.length,
      source_refs: clusterRaws.map((raw) => raw.raw_id).join(', '),
      last_verified_at: '',
      notes,
      submission_status:
        duplicateStatus === 'UNRESOLVED'
          ? 'ON_HOLD'
          : entityType === '相關場所（非書店）'
            ? 'EXCLUDED_NON_BOOKSTORE'
            : 'NOT_READY',
      raw_ids: clusterRaws.map((raw) => raw.raw_id),
      region_text: district ? (DISTRICT_LABEL_BY_CODE[district] ?? district) : '',
    });
  });

  // Sources sheet rows.
  const sources: IntakeSourceRow[] = raws.map((raw) => {
    const clusterIndex = rawToCluster.get(raw.rowIndex)!;
    return {
      source_id: raw.raw_id,
      source_file: raw.source_file,
      source_file_id: raw.source_file_id,
      source_type: raw.source_type,
      source_url: '',
      original_name: raw.original_name,
      original_address: raw.original_address ?? '',
      original_description: raw.original_description ?? '',
      extracted_text: raw.extracted_text,
      collected_at: '',
      parse_status: raw.extracted_by?.includes('manual') ? 'manual_transcription' : 'extracted',
      related_intake_id: intakeByCluster.get(clusterIndex) ?? '',
      notes: [
        raw.region_text ? `region=${raw.region_text}` : '',
        raw.status_hint || '',
        raw.original_hours ? `hours=${raw.original_hours}` : '',
        raw.notes ?? '',
      ]
        .filter(Boolean)
        .join('; '),
      region: raw.district ?? '',
      original_hours: raw.original_hours ?? '',
      status_hint: raw.status_hint || 'UNKNOWN',
    };
  });

  // Duplicates sheet rows.
  const pairRows: DuplicateReviewRow[] = [];
  const groupIdByPairRoot = new Map<number, string>();
  const dupUf = new UnionFind(raws.length);
  for (const pair of pairs) dupUf.union(pair.a, pair.b);
  const groupIds = new Map<number, string>();
  let dupGroupSeq = 0;
  for (const pair of pairs) {
    const root = dupUf.find(pair.a);
    let groupId = groupIds.get(root);
    if (!groupId) {
      dupGroupSeq += 1;
      groupId = `DUP-${String(dupGroupSeq).padStart(4, '0')}`;
      groupIds.set(root, groupId);
    }
    void groupIdByPairRoot;
    const rawA = raws[pair.a]!;
    const rawB = raws[pair.b]!;
    const clusterA = rawToCluster.get(pair.a)!;
    const clusterB = rawToCluster.get(pair.b)!;
    const sameCluster = clusterA === clusterB;
    const conflicts = sameCluster ? (clusterConflicts.get(clusterA) ?? []) : [];
    let conflictingFields = conflicts.join(', ');
    if (!sameCluster) {
      const regionsA = clusterRegions(raws, clusters[clusterA]!);
      const regionsB = clusterRegions(raws, clusters[clusterB]!);
      if (regionsA[0] && regionsB[0] && regionsA[0] !== regionsB[0]) conflictingFields = 'district';
    }
    const status = sameCluster && conflicts.length > 0 ? 'UNRESOLVED' : pair.status;
    const suggestedAction =
      status === 'LIKELY_DUPLICATE'
        ? sameCluster
          ? `confirm_merged_candidate ${intakeByCluster.get(clusterA)}`
          : `merge_candidate_into ${intakeByCluster.get(clusterA)}`
        : status === 'RELATED_ENTITY'
          ? 'keep_separate_related_entity'
          : status === 'DISTINCT_BRANCH'
            ? 'keep_separate_distinct_branch'
            : status === 'UNRESOLVED'
              ? 'manual_review_required'
              : 'review';
    pairRows.push({
      candidate_group_id: groupId,
      record_a: rawA.raw_id,
      record_b: rawB.raw_id,
      match_reason: pair.reason,
      match_score: pair.score,
      conflicting_fields: conflictingFields,
      suggested_action: suggestedAction,
      review_status: 'UNREVIEWED',
      reviewer_notes:
        status === 'UNRESOLVED'
          ? `請核對 ${intakeByCluster.get(clusterA)} / ${intakeByCluster.get(clusterB)} 的衝突欄位`
          : '',
      raw_a: rawA.raw_id,
      raw_b: rawB.raw_id,
      intake_a: intakeByCluster.get(clusterA) ?? '',
      intake_b: intakeByCluster.get(clusterB) ?? '',
      candidate_status: status,
    });
  }
  pairRows.sort(
    (a, b) =>
      a.candidate_group_id.localeCompare(b.candidate_group_id) ||
      a.record_a.localeCompare(b.record_a) ||
      a.record_b.localeCompare(b.record_b),
  );

  // Submission readiness.
  const submissionQueue: SubmissionQueueRow[] = masterRows.map((master) => {
    const isNonBook = master.entity_type === '相關場所（非書店）';
    const missing: string[] = [];
    if (!master.name_zh && !master.name_en) missing.push('name');
    if (!master.address) missing.push('address');
    if (!master.district) missing.push('district');
    if (!master.latitude) missing.push('latitude');
    if (!master.longitude) missing.push('longitude');
    if (master.verification_status !== 'VERIFIED') missing.push('verification');
    const missingData = missing.filter((field) => field !== 'verification');
    let readiness = 'NEEDS_ENRICHMENT';
    if (isNonBook) readiness = 'EXCLUDED_NON_BOOKSTORE';
    else if (master.duplicate_status === 'UNRESOLVED') readiness = 'BLOCKED_UNRESOLVED_CONFLICT';
    else if (missingData.length > 0) readiness = 'NEEDS_ENRICHMENT';
    else if (master.verification_status !== 'VERIFIED') readiness = 'NEEDS_VERIFICATION';
    else readiness = 'READY_FOR_SUBMISSION';
    return {
      intake_id: master.intake_id,
      name_zh: master.name_zh || master.name_en,
      readiness_status: readiness,
      missing_required_fields: missing.join('; '),
      unresolved_conflicts:
        master.duplicate_status === 'UNRESOLVED' ? master.notes || 'duplicate/status conflict' : '',
      image_status: 'NO_IMAGES',
      target_operation: master.bookstore_id ? 'UPDATE_EXISTING' : 'CREATE_NEW',
      submission_notes: isNonBook
        ? '非書店／相關場所，僅保留作候選，不提交正式資料'
        : '尚未核實；不得直接提交正式 JSON；需補齊地址／座標／來源核實',
      last_exported_at: '',
    };
  });

  const changeLog: IntakeChangeRow[] = masterRows.map((master) => ({
    intake_id: master.intake_id,
    change_time: now.toISOString(),
    changed_field: 'created',
    old_value: '',
    new_value: master.name_zh || master.name_en,
    change_reason: 'initial intake extraction',
    change_source: master.source_refs,
    operator: 'intake-pipeline',
    review_status: 'AUTO',
  }));

  const files: SourceFileInventoryRow[] = extracted.files.map((file) => ({ ...file }));

  const statusCounts = (status: DuplicateStatus): number =>
    pairRows.filter((row) => row.candidate_status === status).length;
  const coverage = (field: string): number =>
    masterRows.filter(
      (master) => String((master as unknown as Record<string, unknown>)[field] ?? '').trim() !== '',
    ).length;
  const stats: Record<string, number> = {
    source_files: files.length,
    source_parse_ok: files.filter((file) => !/unsupported/.test(file.parse_status)).length,
    raw_source_records: raws.length,
    master_candidates: masterRows.length,
    unique_raw_records_merged: masterRows.filter((m) => m.source_count > 1).length,
    duplicate_pairs_total: pairRows.length,
    duplicate_pairs_likely: statusCounts('LIKELY_DUPLICATE'),
    duplicate_pairs_confirmed: statusCounts('CONFIRMED_DUPLICATE'),
    duplicate_pairs_distinct_branch: statusCounts('DISTINCT_BRANCH'),
    duplicate_pairs_related_entity: statusCounts('RELATED_ENTITY'),
    duplicate_pairs_unresolved: statusCounts('UNRESOLVED'),
    masters_with_status_unresolved: masterRows.filter((m) => m.duplicate_status === 'UNRESOLVED')
      .length,
    masters_with_status_likely: masterRows.filter((m) => m.duplicate_status === 'LIKELY_DUPLICATE')
      .length,
    masters_with_status_unreviewed: masterRows.filter((m) => m.duplicate_status === 'UNREVIEWED')
      .length,
    masters_multi_source: masterRows.filter((m) => m.source_count > 1).length,
    masters_with_branch_name: masterRows.filter((m) => m.branch_name).length,
    masters_with_brand_id: masterRows.filter((m) => m.brand_id).length,
    masters_non_bookstore_related: masterRows.filter((m) => m.entity_type === '相關場所（非書店）')
      .length,
    coverage_name_zh:
      coverage('name_zh') + masterRows.filter((m) => !m.name_zh && m.name_en).length,
    coverage_name_en: coverage('name_en'),
    coverage_district: coverage('district'),
    coverage_address: coverage('address'),
    coverage_phone: coverage('phone'),
    coverage_website: coverage('website'),
    coverage_instagram: coverage('instagram'),
    coverage_facebook: coverage('facebook'),
    coverage_latitude: coverage('latitude'),
    coverage_longitude: coverage('longitude'),
    coverage_business_hours: coverage('business_hours'),
    coverage_category: coverage('category'),
    coverage_description: coverage('description'),
    coverage_operating_status_known: masterRows.filter(
      (m) => m.operating_status && m.operating_status !== 'UNKNOWN',
    ).length,
    readiness_ready: submissionQueue.filter(
      (row) => row.readiness_status === 'READY_FOR_SUBMISSION',
    ).length,
    readiness_needs_verification: submissionQueue.filter(
      (row) => row.readiness_status === 'NEEDS_VERIFICATION',
    ).length,
    readiness_needs_enrichment: submissionQueue.filter(
      (row) => row.readiness_status === 'NEEDS_ENRICHMENT',
    ).length,
    readiness_blocked: submissionQueue.filter(
      (row) => row.readiness_status === 'BLOCKED_UNRESOLVED_CONFLICT',
    ).length,
    readiness_excluded_non_bookstore: submissionQueue.filter(
      (row) => row.readiness_status === 'EXCLUDED_NON_BOOKSTORE',
    ).length,
    curated_alias_raw_records_matched: raws.filter((raw) => raw.aliasKeys.length > 0).length,
  };

  return {
    generated_at: now.toISOString(),
    source_root_label: sourceRootLabel,
    files,
    rawRecords: raws,
    sources,
    masters: masterRows,
    duplicates: pairRows,
    submissionQueue,
    changeLog,
    stats,
  };
}

function cleanAliasNames(raw: RawRecord): string[] {
  const value = raw.name_override ?? raw.original_name;
  const out: string[] = [];
  const features = raw.features;
  for (const run of features.zhRuns) {
    if (run !== features.zhFull && run.length >= 2) out.push(run);
  }
  if (features.enFull) out.push(features.enFull);
  if (value.includes('|')) {
    for (const part of value.split('|')) out.push(toTraditional(part.trim()));
  }
  return out;
}

function uniqueList(values: Array<string | null | undefined>): string[] {
  return [...new Set(values.map((v) => v?.trim()).filter((v): v is string => Boolean(v)))];
}

export type { SourceFileInventoryRow };
export { traditionalizeDistrictCode, extractAddressFromText };
