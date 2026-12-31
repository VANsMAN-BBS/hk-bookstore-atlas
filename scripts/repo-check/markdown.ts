import { existsSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import type { RepoFinding } from './types';

export interface MarkdownLinkStats {
  files: number;
  links: number;
  findings: RepoFinding[];
}

function stripInlineCode(line: string): string {
  return line.replace(/`+[^`]*`+/g, '');
}

export function slugifyHeading(heading: string): string {
  const text = heading
    .trim()
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\p{M}\s_-]/gu, '')
    .replace(/\s/g, '-');
  return text;
}

function collectHeadingAnchors(text: string): Set<string> {
  const anchors = new Set<string>();
  const counts = new Map<string, number>();
  let inFence = false;
  for (const rawLine of text.split(/\r?\n/)) {
    const trimmed = rawLine.trimStart();
    if (/^(```|~~~)/.test(trimmed)) {
      inFence = !inFence;
      continue;
    }
    if (inFence) continue;
    const match = /^(#{1,6})\s+(.+?)\s*#*\s*$/.exec(trimmed);
    if (!match?.[2]) continue;
    const base = slugifyHeading(match[2]);
    const count = counts.get(base) ?? 0;
    counts.set(base, count + 1);
    anchors.add(count === 0 ? base : `${base}-${count}`);
  }
  return anchors;
}

export function checkMarkdownLinks(root: string, markdownFiles: string[]): MarkdownLinkStats {
  const findings: RepoFinding[] = [];
  const anchorCache = new Map<string, Set<string>>();
  let linkCount = 0;

  function anchorsFor(file: string): Set<string> {
    const cached = anchorCache.get(file);
    if (cached) return cached;
    const anchors = collectHeadingAnchors(readFileSync(path.resolve(root, file), 'utf8'));
    anchorCache.set(file, anchors);
    return anchors;
  }

  for (const file of [...markdownFiles].sort()) {
    const fullPath = path.resolve(root, file);
    if (!existsSync(fullPath) || !statSync(fullPath).isFile()) continue;
    const lines = readFileSync(fullPath, 'utf8').split(/\r?\n/);
    let inFence = false;
    let fenceChar = '';
    lines.forEach((rawLine, index) => {
      const trimmed = rawLine.trimStart();
      const fence = /^(```|~~~)/.exec(trimmed);
      if (fence?.[1]) {
        if (!inFence) {
          inFence = true;
          fenceChar = fence[1];
        } else if (fence[1] === fenceChar) {
          inFence = false;
          fenceChar = '';
        }
        return;
      }
      if (inFence) return;
      const line = stripInlineCode(rawLine);
      for (const match of line.matchAll(/(!?)\[[^\]]*\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g)) {
        const rawTarget = (match[2] ?? '').replace(/^<|>$/g, '').trim();
        if (!rawTarget) continue;
        if (/^(?:[a-z][a-z0-9+.-]*:|\/\/)/i.test(rawTarget)) continue; // http(s), mailto, etc.
        linkCount += 1;
        const hashIndex = rawTarget.indexOf('#');
        const rawPath = (hashIndex === -1 ? rawTarget : rawTarget.slice(0, hashIndex))
          .split('?')[0]
          ?.replace(/\\/g, '/');
        const rawAnchor = hashIndex === -1 ? '' : rawTarget.slice(hashIndex + 1);
        let targetRel = file;
        if (rawPath) {
          try {
            targetRel = decodeURIComponent(rawPath);
          } catch {
            targetRel = rawPath;
          }
          const resolved = path.resolve(root, path.dirname(file), targetRel);
          if (!existsSync(resolved)) {
            findings.push({
              section: 'markdown',
              severity: 'FAIL',
              file,
              line: index + 1,
              message: `broken Markdown link target: ${rawPath}`,
            });
            continue;
          }
          if (
            !resolved.startsWith(path.resolve(root) + path.sep) &&
            resolved !== path.resolve(root)
          ) {
            findings.push({
              section: 'markdown',
              severity: 'FAIL',
              file,
              line: index + 1,
              message: `Markdown link escapes the repository: ${rawPath}`,
            });
            continue;
          }
          targetRel = path.relative(root, resolved).replace(/\\/g, '/');
        }
        if (rawAnchor) {
          if (!/\.md$/i.test(targetRel)) continue;
          let anchor = rawAnchor;
          try {
            anchor = decodeURIComponent(rawAnchor);
          } catch {
            // keep raw anchor
          }
          if (!anchorsFor(targetRel).has(anchor)) {
            findings.push({
              section: 'markdown',
              severity: 'FAIL',
              file,
              line: index + 1,
              message: `broken Markdown anchor #${anchor} in ${targetRel}`,
            });
          }
        }
      }
    });
  }

  return { files: markdownFiles.length, links: linkCount, findings };
}
