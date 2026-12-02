#!/usr/bin/env node
// Rebuilds docs/STORY-STATUS.md from the `- **Status:**` line of every story in
// docs/stories/EP-xx-stories.md: the per-epic count table and the Partial stories list (the text
// after `Partial:` is the gap). Branches run this instead of editing the file by hand
// (docs/setup/parallel-lanes.md).
//
// Usage: npm run docs:status            writes docs/STORY-STATUS.md
//        npm run docs:status -- --check fails when the file differs from what would be written (CI)
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const storiesDir = join(root, 'docs', 'stories');
const outFile = join(root, 'docs', 'STORY-STATUS.md');
const check = process.argv.includes('--check');

const VALUES = ['Done', 'Partial', 'Not started', 'Deferred', 'Later'];
const STATUS = /^- \*\*Status:\*\* (Done|Partial|Not started|Deferred|Later)\b[.:]?\s*(.*)$/;

const problems = [];
const epics = [];
const partials = [];

const files = readdirSync(storiesDir)
  .filter((f) => /^EP-\d{2}-stories\.md$/.test(f))
  .sort();
for (const file of files) {
  const epic = file.slice(0, 5);
  const counts = Object.fromEntries(VALUES.map((v) => [v, 0]));
  let total = 0;
  let story = null;
  const finish = () => {
    if (story && !story.status) problems.push(`${file}: ${story.id} has no Status line`);
  };
  for (const line of readFileSync(join(storiesDir, file), 'utf8').split('\n')) {
    const id = line.match(/^- \*\*Story ID:\*\* (\S+)/);
    if (id) {
      finish();
      story = { id: id[1], title: null, status: null };
      total += 1;
      continue;
    }
    if (!story) continue;
    if (line.startsWith('- **Status:**')) {
      const m = line.match(STATUS);
      if (!m) {
        problems.push(`${file}: ${story.id} has an unknown status: ${line}`);
        story.status = 'unknown';
        continue;
      }
      if (story.status) problems.push(`${file}: ${story.id} has more than one Status line`);
      story.status = m[1];
      counts[m[1]] += 1;
      if (m[1] === 'Partial') {
        if (!m[2]) problems.push(`${file}: ${story.id} is Partial without a gap`);
        story.gap = m[2];
        partials.push(story);
      }
      continue;
    }
    const title = line.match(/^- \*\*Title:\*\* (.+)$/);
    if (title) story.title = title[1].trim();
  }
  finish();
  epics.push({ epic, file, total, counts });
}
for (const p of partials) if (!p.title) problems.push(`${p.id} has no Title line`);
if (problems.length > 0) {
  for (const p of problems) console.error(p);
  process.exit(1);
}

const row = (cells) => `| ${cells.join(' | ')} |`;
const sum = (key) => epics.reduce((n, e) => n + (key === 'total' ? e.total : e.counts[key]), 0);
const text = [
  '# Story status',
  '',
  'The status of each story is the `- **Status:**` line under its Story ID in `docs/stories/EP-xx-stories.md`. Only work merged to `main` counts. This file is generated from those lines by `npm run docs:status` (CI fails when it is out of date: `npm run docs:status -- --check`); do not edit it by hand. Branches change the Status lines and run the command; the file is regenerated on `main` after merges (docs/setup/parallel-lanes.md).',
  '',
  'Values: Done means the acceptance criteria are met on `main`. Partial means the story is built with a named gap. Not started means nothing is merged for it. Deferred means a decision keeps it out of v1. Later means it is planned after v1.',
  '',
  row(['Epic', 'Total stories', ...VALUES]),
  row(Array(VALUES.length + 2).fill('---')),
  ...epics.map((e) => row([`[${e.epic}](stories/${e.file})`, e.total, ...VALUES.map((v) => e.counts[v])])),
  row(['Total', sum('total'), ...VALUES.map(sum)]),
  '',
  '## Partial stories',
  '',
  ...partials.map((p) => `- ${p.id} ${p.title}: ${p.gap}`),
  '',
  'Open follow-ups are in `docs/followups.md`. The EP-38 acceptance map is in `docs/setup/backup.md`.',
  '',
].join('\n');

let current = '';
try {
  current = readFileSync(outFile, 'utf8');
} catch {}
if (check) {
  if (current !== text) {
    console.error('docs/STORY-STATUS.md is out of date. Run `npm run docs:status` and commit the result.');
    process.exit(1);
  }
  console.log(`story status check: ok (${sum('total')} stories in ${epics.length} epics)`);
} else {
  writeFileSync(outFile, text);
  console.log(`${current === text ? 'unchanged' : 'wrote'} docs/STORY-STATUS.md (${sum('total')} stories in ${epics.length} epics)`);
}
