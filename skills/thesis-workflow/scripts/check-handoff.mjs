#!/usr/bin/env node
/**
 * Portable offline validator for the thesis-workflow Agent Skill.
 * Zero external dependencies — works in Node >= 20 across Codex, Antigravity, Cursor, Claude, etc.
 *
 * Usage:
 *   node skills/thesis-workflow/scripts/check-handoff.mjs --draft thesis-formal.md --handoff ai-handoff.json
 */
import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';

function normalizeShingleText(text) {
  return text
    .replace(/\[\d+\]/g, '')
    .replace(/[#*_`>]/g, '')
    .replace(/[\s\p{P}\p{S}]+/gu, '')
    .toLowerCase();
}

export function jaccard4Gram(a, b) {
  const toSet = (input) => {
    const norm = normalizeShingleText(input);
    const out = new Set();
    if (norm.length < 4) {
      if (norm) out.add(norm);
      return out;
    }
    for (let i = 0; i <= norm.length - 4; i += 1) {
      out.add(norm.slice(i, i + 4));
    }
    return out;
  };
  const sa = toSet(a);
  const sb = toSet(b);
  if (!sa.size || !sb.size) return 0;
  let inter = 0;
  for (const item of sa) {
    if (sb.has(item)) inter += 1;
  }
  const union = sa.size + sb.size - inter;
  return union ? inter / union : 0;
}

export function auditDraftAndHandoff({ draftMarkdown = '', handoffJson = null }) {
  const errors = [];
  const warnings = [];
  let sourceCount = 0;

  if (handoffJson) {
    if (handoffJson.purpose !== 'transparent-ai-collaboration-handoff') {
      errors.push('ai-handoff.json missing purpose="transparent-ai-collaboration-handoff".');
    }
    if (!handoffJson.ethicalBoundary?.noFabricatedReferences || !handoffJson.ethicalBoundary?.noDetectorOrPlagiarismEvasion) {
      errors.push('ai-handoff.json missing required ethicalBoundary flags.');
    }
    if (!Array.isArray(handoffJson.sources)) {
      errors.push('ai-handoff.json missing sources array.');
    } else {
      sourceCount = handoffJson.sources.length;
    }
    if (typeof handoffJson.continuationPrompt !== 'string' || !handoffJson.continuationPrompt.trim()) {
      errors.push('ai-handoff.json missing non-empty continuationPrompt.');
    }
    const serialized = JSON.stringify(handoffJson);
    if (/\b(?:sk-[A-Za-z0-9]{16,}|xai-[A-Za-z0-9]{16,}|Bearer\s+[A-Za-z0-9._-]{16,})\b/.test(serialized)) {
      errors.push('Potential API key or Bearer token detected in ai-handoff.json! Remove credentials before sharing.');
    }
  }

  if (draftMarkdown.trim()) {
    const bodyOnly = draftMarkdown.split(/^##[ \t]+(?:参考文献|References)[ \t]*$/im)[0] ?? draftMarkdown;
    const todoCount = (bodyOnly.match(/\[TODO(?:\s*[:：][^\]\r\n]*)?\]/gi) ?? []).length;
    if (todoCount) {
      warnings.push(`${todoCount} draft [TODO] marker(s) need author evidence or revision.`);
    }
    const cited = [...bodyOnly.matchAll(/\[(\d+)\]/g)].map((m) => Number(m[1]));
    if (sourceCount > 0) {
      const outOfRange = [...new Set(cited.filter((n) => n < 1 || n > sourceCount))];
      if (outOfRange.length) {
        errors.push(`Out-of-range citation numbers found: ${outOfRange.map((n) => `[${n}]`).join(', ')} (valid range 1..${sourceCount}).`);
      }
    }

    const paragraphs = bodyOnly
      .split(/\n{2,}/)
      .map((p) => p.trim())
      .filter((p) => p.length >= 28 && !p.startsWith('#') && !p.startsWith('|') && !p.startsWith('**关键词**'));

    const uncited = paragraphs.filter((p) => !/\[\d+\]/.test(p));
    if (uncited.length) {
      warnings.push(`${uncited.length} substantive paragraph(s) lack a [n] citation (flagged as 无文献支撑).`);
    }

    for (let i = 0; i < paragraphs.length; i += 1) {
      for (let j = i + 1; j < paragraphs.length; j += 1) {
        const sim = jaccard4Gram(paragraphs[i], paragraphs[j]);
        if (sim >= 0.42) {
          warnings.push(
            `High internal similarity (${Math.round(sim * 100)}%) between paragraph ${i + 1} and paragraph ${j + 1}; consider honest revision while keeping citations.`,
          );
        }
      }
    }
  }

  return {
    ok: errors.length === 0,
    sourceCount,
    errors,
    warnings,
  };
}

async function main() {
  const args = process.argv.slice(2);
  let draftPath = '';
  let handoffPath = '';
  for (let i = 0; i < args.length; i += 1) {
    if (args[i] === '--draft' && args[i + 1]) draftPath = args[++i];
    else if (args[i] === '--handoff' && args[i + 1]) handoffPath = args[++i];
  }
  if (!draftPath && !handoffPath) {
    console.error('Usage: node skills/thesis-workflow/scripts/check-handoff.mjs [--draft thesis-formal.md] [--handoff ai-handoff.json]');
    process.exit(2);
  }

  const draftMarkdown = draftPath ? await readFile(draftPath, 'utf8') : '';
  const handoffJson = handoffPath ? JSON.parse(await readFile(handoffPath, 'utf8')) : null;
  const result = auditDraftAndHandoff({ draftMarkdown, handoffJson });
  console.log(JSON.stringify(result, null, 2));
  process.exit(result.ok ? 0 : 1);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await main();
}
