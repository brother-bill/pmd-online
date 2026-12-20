/**
 * Keeps the work a doc leaves undone where somebody will find it: under the
 * doc's `## Open items`, each bullet with its ticket (#6319, parts 1 and 2).
 *
 * The convention (apps/pmd-online/CLAUDE.md, "Workflow", and
 * docs/design/README.md): a doc under docs/audit or docs/design that leaves
 * work undone has an Open items section. Every bullet there starts with a
 * ticket id (`#1234`, or `repo#1234`) or with `none (<reason>)`, and may add
 * `done`, `frozen` or `superseded by #id` after its id. A generated audit
 * emits a Needs a decision section (one bullet per candidate, its name first)
 * and an Open items section covering every candidate. Every design doc
 * (`docs/design/*.md`, the folder's README excepted) has the section, even
 * one that leaves nothing undone, which says so in a `none (<reason>)` bullet
 * (the missed-work audit of 2026-12-19: a doc without one was where approved
 * work went missing, since nothing but this check reads a closed doc).
 *
 *   pnpm run lint:doc-followups             # report, exit 1 on a finding
 *   pnpm run lint:doc-followups -- <path>   # only these files or directories
 *
 * (`node scripts/doc-followups/check.mjs [path...]` underneath.) It reads
 * `docs/audit/**\/*.md` and `docs/design/**\/*.md` and fails on:
 *
 *   (a) an Open items bullet with no ticket id and no `none (<reason>)`;
 *   (b) a block outside Open items holding a marker word (`MARKERS`: phase 2,
 *       deferred, follow-up, TODO, not yet checked, open question) with no
 *       ticket id in the same block and no entry in `allowlist.mjs` matching
 *       it. Code spans, link targets and fences are not read;
 *   (c) in a generated doc, a Needs a decision candidate that no Open items
 *       bullet names;
 *   (d) a design doc (`requiresOpenItems`) with no Open items section, or
 *       one with no bullet in it.
 *
 * BLOCKS are the superproject's `scripts/docs-drift.mjs` blocks, so a
 * sentence wrapped over two lines is read whole: a paragraph (non-blank lines
 * up to a blank one), and each heading, table row and list item (with its
 * continuation lines) a block of its own; a fenced block is one block.
 *
 * A GENERATED region starts at the heading above a `<!-- GENERATED` comment
 * and runs to the next heading at the same or a higher level; under the H1
 * that is the whole file. Rule (b) skips it (the generator owns its words,
 * and fixes them at the source); rule (c) is what checks it.
 *
 * The BASELINE: a doc with (b) hits from before this check carries
 * `<!-- doc-followups-baseline: N -->` under its H1. It passes at exactly N
 * hits. Above N every hit is reported; below N it fails once, asking to lower
 * the count (or delete the comment at 0), so a fix never leaves headroom for
 * a new untracked follow-up. The counts only shrink, like
 * `eslint-rules/lib-allowlist.mjs`; the backfill tickets of #6319 remove them.
 * The baseline excuses rule (b) only: no doc is excused from (a), (c) or (d).
 *
 * `readOpenItems(file)` is the parser the rest of #6319's sweep reuses
 * (`sweep.mjs` holds the bullets against the fleet board).
 * Node builtins only, like the other scripts here.
 */

import console from 'node:console';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, resolve, sep } from 'node:path';
import process from 'node:process';
import { fileURLToPath, URL } from 'node:url';
import { DOC_FOLLOWUPS_ALLOWLIST } from './allowlist.mjs';

export const APP_ROOT = fileURLToPath(new URL('../..', import.meta.url));

/** The folders read, relative to the app root. */
export const SCANNED_DIRS = ['docs/audit', 'docs/design'];

/** Words that say work is left undone. Matched case-insensitively, as whole words. */
export const MARKERS = [
    { name: 'phase 2', pattern: /\bphase[\s-]+(?:2|two)\b(?![.\d])/i },
    { name: 'deferred', pattern: /\bdeferred\b/i },
    { name: 'follow-up', pattern: /\bfollow[\s-]?ups?\b/i },
    { name: 'TODO', pattern: /\bTODO\b/i },
    { name: 'not yet checked', pattern: /\bnot\s+yet\s+checked\b/i },
    { name: 'open question', pattern: /\bopen\s+questions?\b/i },
];

/** A ticket id: `#1234`, or another repository's `api-time#620`. Never a link's `page.md#anchor`. */
const TICKET = /(?<![\w&/.#-])(?:[A-Za-z][\w-]*)?#\d+\b/;
const TICKET_AT_START = /^((?:[A-Za-z][\w-]*)?#\d+)\b/;

/** The baseline comment under the H1. */
const BASELINE = /<!--\s*doc-followups-baseline:\s*(\d+)\s*-->/;
const GENERATED = /<!--\s*GENERATED\b/;

/** The command the summary points at. */
export const COMMAND = 'pnpm run lint:doc-followups';

/**
 * @typedef {{
 *   line: number, endLine: number, text: string, fenced: boolean,
 *   kind: 'heading' | 'item' | 'row' | 'paragraph' | 'fence',
 *   level?: number, indent?: number,
 *   headings: Array<{ level: number, text: string, line: number }>,
 * }} Block
 */

/**
 * The blocks of a Markdown text (see BLOCKS in the header). `headings` are the
 * headings a block sits under, outermost first; a heading's own list ends with
 * itself. Lines are 1-based.
 *
 * @param {string} text
 * @returns {Block[]}
 */
export function scanBlocks(text) {
    /** @type {Block[]} */
    const blocks = [];
    /** @type {Array<{ level: number, text: string, line: number }>} */
    const headings = [];
    let fence = null;
    let open = false; // whether the next non-blank line may join the current block
    const start = (kind, number, line, extra = {}) => {
        blocks.push({ line: number, endLine: number, text: line, fenced: kind === 'fence', kind, headings: [...headings], ...extra });
    };
    const join = (number, line) => {
        const block = blocks[blocks.length - 1];
        block.text += `\n${line}`;
        block.endLine = number;
    };
    text.split('\n').forEach((raw, index) => {
        const number = index + 1;
        const line = raw.replace(/\r$/, '');
        const marker = /^\s{0,3}(`{3,}|~{3,})/.exec(line);
        if (fence) {
            join(number, line);
            if (marker && marker[1][0] === fence[0] && marker[1].length >= fence.length && !line.slice(marker[0].length).trim()) {
                fence = null;
            }
            return;
        }
        if (marker) {
            fence = marker[1];
            open = false;
            start('fence', number, line);
            return;
        }
        if (!line.trim()) {
            open = false;
            return;
        }
        const heading = /^\s{0,3}(#{1,6})\s+(.*?)(?:\s+#+)?\s*$/.exec(line);
        if (heading) {
            const level = heading[1].length;
            while (headings.length && headings[headings.length - 1].level >= level) headings.pop();
            headings.push({ level, text: heading[2], line: number });
            open = false;
            start('heading', number, line, { level });
            return;
        }
        const row = /^\s*\|/.test(line);
        const item = /^(\s*)(?:[-*+]|\d+[.)])\s/.exec(line);
        if (row) start('row', number, line);
        else if (item) start('item', number, line, { indent: item[1].replace(/\t/g, '    ').length });
        else if (!open) start('paragraph', number, line);
        else join(number, line);
        open = !row;
    });
    return blocks;
}

/** A heading's words without a section number: "7. Open items" → "open items". */
function headingName(text) {
    return text
        .replace(/[*_`]/g, '')
        .replace(/^(?:§\s*)?\d+(?:\.\d+)*\.?\s+/, '')
        .trim()
        .toLowerCase();
}

const isSection = (name) => (block) => block.headings.some((h) => headingName(h.text) === name);
const isOpenItemsHeading = (block) => block.kind === 'heading' && block.level >= 2 && headingName(block.headings[block.headings.length - 1].text) === 'open items';
const inOpenItems = isSection('open items');
const inNeedsDecision = isSection('needs a decision');

/** `text` with code spans, link targets, autolinks and HTML comments blanked out. */
export function prose(text) {
    return text
        .replace(/(`+)(?!`)[\s\S]*?[^`]\1(?!`)|``/g, ' ')
        .replace(/\]\([^)]*\)/g, ']')
        .replace(/^\s*\[[^\]]+\]:\s*\S+/gm, ' ')
        .replace(/<(?:https?:|mailto:)[^>]*>/g, ' ')
        .replace(/<!--[\s\S]*?-->/g, ' ');
}

/**
 * The generated regions of a doc as `[fromLine, toLine]` (inclusive): from the
 * heading above each `<!-- GENERATED` comment to the line before the next
 * heading at the same or a higher level (the whole file under the H1, or with
 * no heading above it).
 *
 * @param {Block[]} blocks
 * @returns {Array<[number, number]>}
 */
export function generatedRegions(blocks) {
    const regions = [];
    const last = blocks.length ? blocks[blocks.length - 1].endLine : 0;
    for (const block of blocks) {
        if (block.fenced || !GENERATED.test(block.text)) continue;
        const owner = block.kind === 'heading' ? block.headings[block.headings.length - 2] : block.headings[block.headings.length - 1];
        if (!owner || owner.level === 1) {
            regions.push([1, Infinity]);
            continue;
        }
        const next = blocks.find((b) => b.kind === 'heading' && b.line > owner.line && (b.level ?? 7) <= owner.level);
        regions.push([owner.line, next ? next.line - 1 : Math.max(last, owner.line)]);
    }
    return regions;
}

const within = (regions, block) => regions.some(([from, to]) => block.line >= from && block.line <= to);

/**
 * The top-level list items of the sections named `section`: each with the
 * text of its nested items appended, since a sub-bullet belongs to its parent.
 *
 * @param {Block[]} blocks
 * @param {(block: Block) => boolean} inSection
 */
function sectionBullets(blocks, inSection) {
    /** @type {Array<{ line: number, text: string }>} */
    const bullets = [];
    let top = null;
    let sectionLine = -1;
    for (const block of blocks) {
        if (block.kind === 'heading' || !inSection(block)) {
            top = null;
            continue;
        }
        const owner = block.headings[block.headings.length - 1]?.line ?? 0;
        if (owner !== sectionLine) {
            sectionLine = owner;
            top = null;
        }
        if (block.kind !== 'item') continue;
        if (top === null || (block.indent ?? 0) <= top) {
            top = block.indent ?? 0;
            bullets.push({ line: block.line, text: block.text });
        } else {
            bullets[bullets.length - 1].text += `\n${block.text}`;
        }
    }
    return bullets;
}

/** A bullet's opening words with list marker, emphasis and link targets taken off. */
function bulletHead(text) {
    return text
        .replace(/^\s*(?:[-*+]|\d+[.)])\s+/, '')
        .replace(/\]\([^)]*\)/g, ']')
        .replace(/\*\*|__|~~|[[\]]/g, '')
        .replace(/\s+/g, ' ')
        .trim();
}

/** The text inside the parentheses opening `text` (which starts with `(`), nesting allowed. */
function parenthesized(text) {
    let depth = 0;
    for (let i = 0; i < text.length; i++) {
        if (text[i] === '(') depth++;
        else if (text[i] === ')' && --depth === 0) return { inside: text.slice(1, i), rest: text.slice(i + 1) };
    }
    return null;
}

/**
 * @typedef {{
 *   line: number, ids: string[], status: 'open' | 'done' | 'frozen' | 'superseded' | 'none',
 *   reason: string, supersededBy?: string,
 * }} OpenItem
 */

/**
 * One Open items bullet. `ids` are the ticket ids it opens with (empty for
 * `none (…)`, and for a bullet that breaks the convention, whose status is
 * then `open`). `reason` is the words inside `none (…)`, otherwise what
 * follows the ids and the status word. `supersededBy` is the id after
 * `superseded by`. `frozen` is work the owner parked in the Freezer: still
 * undone, and nothing picks it up until it is thawed.
 *
 * @param {{ line: number, text: string }} bullet
 * @returns {OpenItem}
 */
export function parseBullet({ line, text }) {
    let rest = bulletHead(text);
    const none = /^none\s*(?=\()/i.exec(rest);
    if (none) {
        const paren = parenthesized(rest.slice(none[0].length));
        const reason = paren?.inside.trim() ?? '';
        if (reason) return { line, ids: [], status: 'none', reason };
        return { line, ids: [], status: 'open', reason: rest };
    }
    const ids = [];
    for (let m = TICKET_AT_START.exec(rest); m; m = TICKET_AT_START.exec(rest)) {
        ids.push(m[1]);
        rest = rest.slice(m[0].length).replace(/^\s*(?:,|\/|&|\+|\band\b)?\s*(?=(?:[A-Za-z][\w-]*)?#\d)/, '');
    }
    if (ids.length === 0) return { line, ids, status: 'open', reason: rest };
    const lead = /^[\s,:;.—–-]*\(?\s*/.exec(rest)?.[0] ?? '';
    const after = rest.slice(lead.length);
    const superseded = /^superseded\s+by\s+((?:[A-Za-z][\w-]*)?#\d+)\)?/i.exec(after);
    if (superseded) {
        return { line, ids, status: 'superseded', supersededBy: superseded[1], reason: tidy(after.slice(superseded[0].length)) };
    }
    const done = /^done\b\)?/i.exec(after);
    if (done) return { line, ids, status: 'done', reason: tidy(after.slice(done[0].length)) };
    const frozen = /^frozen\b\)?/i.exec(after);
    if (frozen) return { line, ids, status: 'frozen', reason: tidy(after.slice(frozen[0].length)) };
    return { line, ids, status: 'open', reason: tidy(rest) };
}

const tidy = (text) => text.replace(/^[\s,:;.—–-]+/, '').trim();

/**
 * The Open items bullets of a Markdown text.
 *
 * @param {string} text
 * @returns {OpenItem[]}
 */
export function openItemsOf(text) {
    return sectionBullets(scanBlocks(text), inOpenItems).map(parseBullet);
}

/**
 * The Open items bullets of the doc at `file` (#6319's sweep reads these).
 *
 * @param {string} file
 * @returns {OpenItem[]}
 */
export function readOpenItems(file) {
    return openItemsOf(readFileSync(file, 'utf8'));
}

/** The name a Needs a decision candidate opens with: a code span, a bold run, or the words before the first separator. */
export function candidateName(text) {
    const body = text.replace(/^\s*(?:[-*+]|\d+[.)])\s+/, '').trim();
    const code = /^(`+)([\s\S]*?)\1/.exec(body);
    if (code) return code[2].trim();
    const bold = /^(\*\*|__)(.+?)\1/.exec(body);
    if (bold) return bold[2].replace(/`/g, '').trim();
    const link = /^\[([^\]]+)\]/.exec(body);
    if (link) return link[1].replace(/`/g, '').trim();
    return body.split(/\s[—–-]\s|:\s|\s\(|,\s|\.\s|\n/)[0].replace(/[.:,]$/, '').trim();
}

/**
 * @typedef {{ pattern: string | RegExp, reason: string, files?: readonly string[] }} AllowEntry
 * @typedef {{ line: number, rule: 'a' | 'b' | 'c' | 'd' | 'baseline', message: string }} Finding
 */

/**
 * Whether the doc at `path` (app-relative) must carry an Open items section
 * (rule d): every design doc, `docs/design/<name>.md`. Not the folder's
 * README (the index of the docs, not a design), and not a file in a
 * subfolder (`cafe-art/`, a doc's attachments: their leftovers are the
 * parent doc's Open items).
 *
 * @param {string} path
 */
export function requiresOpenItems(path) {
    return /^docs\/design\/[^/]+\.md$/.test(path) && path !== 'docs/design/README.md';
}

/** Whether an allowlist entry excuses `block` in the doc at `path`. */
function allows(entry, path, block) {
    if (entry.files && !entry.files.includes(path)) return false;
    if (typeof entry.pattern === 'string') return block.text.toLowerCase().includes(entry.pattern.toLowerCase());
    return new RegExp(entry.pattern.source, entry.pattern.flags.replace(/[gy]/g, '')).test(block.text);
}

/**
 * Rule (b)'s hits in a doc: `{ line, markers }` per block.
 *
 * @param {string} path app-relative, for `files` in the allowlist
 * @param {Block[]} blocks
 * @param {readonly AllowEntry[]} allowlist
 */
export function untrackedFollowups(path, blocks, allowlist = DOC_FOLLOWUPS_ALLOWLIST) {
    const regions = generatedRegions(blocks);
    const hits = [];
    for (const block of blocks) {
        if (block.fenced || inOpenItems(block) || within(regions, block)) continue;
        const words = prose(block.text);
        const markers = MARKERS.filter((m) => m.pattern.test(words)).map((m) => m.name);
        if (markers.length === 0 || TICKET.test(words)) continue;
        if (allowlist.some((entry) => allows(entry, path, block))) continue;
        hits.push({ line: block.line, markers });
    }
    return hits;
}

/** The baseline a doc declares: `{ line, count }`, or null. */
export function baselineOf(text) {
    const lines = text.split('\n');
    const index = lines.findIndex((line) => BASELINE.test(line));
    if (index === -1) return null;
    return { line: index + 1, count: Number(BASELINE.exec(lines[index])[1]) };
}

/**
 * Every finding in one doc.
 *
 * @param {string} path app-relative
 * @param {string} text
 * @param {{ allowlist?: readonly AllowEntry[] }} [options]
 * @returns {Finding[]}
 */
export function checkDoc(path, text, { allowlist = DOC_FOLLOWUPS_ALLOWLIST } = {}) {
    const blocks = scanBlocks(text);
    /** @type {Finding[]} */
    const findings = [];

    // (a) every Open items bullet is tracked or says why not
    const bullets = sectionBullets(blocks, inOpenItems);
    for (const item of bullets.map(parseBullet)) {
        if (item.ids.length === 0 && item.status !== 'none') {
            findings.push({
                line: item.line,
                rule: 'a',
                message: 'Open items bullet with no ticket: start it with the ticket id (#1234) or with none (<reason>)',
            });
        }
    }

    // (b) undone work outside Open items, against the doc's baseline
    const hits = untrackedFollowups(path, blocks, allowlist);
    const baseline = baselineOf(text);
    const allowed = baseline?.count ?? 0;
    if (hits.length > allowed) {
        for (const hit of hits) {
            findings.push({
                line: hit.line,
                rule: 'b',
                message:
                    `"${hit.markers.join('", "')}" with no ticket id in the block: file the work and name its #id here, ` +
                    'or move it under ## Open items' +
                    (baseline ? ` (the doc's baseline allows ${allowed}, it has ${hits.length})` : ''),
            });
        }
    } else if (baseline && (hits.length < allowed || allowed === 0)) {
        findings.push({
            line: baseline.line,
            rule: 'baseline',
            message:
                hits.length === 0
                    ? `doc-followups-baseline is ${allowed} and the doc has no untracked follow-ups left: delete the comment`
                    : `doc-followups-baseline is ${allowed} and the doc has ${hits.length}: lower it to ${hits.length}`,
        });
    }

    // (d) every design doc keeps its leftovers in one place, even when it has none
    if (requiresOpenItems(path)) {
        const heading = blocks.find(isOpenItemsHeading);
        if (!heading) {
            findings.push({
                line: 1,
                rule: 'd',
                message:
                    'design doc with no ## Open items section: add one listing what the doc leaves undone, each bullet ' +
                    'opening with its ticket (#1234) or none (<reason>); a doc that leaves nothing undone says so, ' +
                    '- none (nothing left undone: <why>)',
            });
        } else if (bullets.length === 0) {
            findings.push({
                line: heading.line,
                rule: 'd',
                message: 'the ## Open items section has no bullet: list each leftover, or write - none (nothing left undone: <why>)',
            });
        }
    }

    // (c) a generated doc's every decision candidate is an Open item
    if (generatedRegions(blocks).length > 0) {
        const named = bullets.map((b) => b.text.toLowerCase());
        for (const candidate of sectionBullets(blocks, inNeedsDecision)) {
            const name = candidateName(candidate.text);
            if (!name || named.some((text) => text.includes(name.toLowerCase()))) continue;
            findings.push({
                line: candidate.line,
                rule: 'c',
                message: `Needs a decision candidate "${name}" is named by no Open items bullet: the generator must emit one for it`,
            });
        }
    }
    return findings.sort((x, y) => x.line - y.line);
}

function* walk(dir) {
    let entries;
    try {
        entries = readdirSync(dir, { withFileTypes: true });
    } catch {
        return;
    }
    for (const entry of entries.sort((x, y) => x.name.localeCompare(y.name))) {
        if (entry.isDirectory()) yield* walk(join(dir, entry.name));
        else if (entry.isFile() && entry.name.endsWith('.md')) yield join(dir, entry.name);
    }
}

/**
 * The docs to read: every scanned folder, or those of `paths` (relative to
 * `cwd`) inside one. The sweep (`sweep.mjs`) reads the same set.
 */
export function* targets(root, paths, cwd) {
    if (paths.length === 0) {
        for (const dir of SCANNED_DIRS) yield* walk(join(root, dir));
        return;
    }
    for (const path of paths) {
        const absolute = resolve(cwd, path);
        const files = statSync(absolute).isDirectory() ? [...walk(absolute)] : [absolute];
        for (const file of files) {
            const rel = relative(root, file).split(sep).join('/');
            if (file.endsWith('.md') && SCANNED_DIRS.some((dir) => rel.startsWith(`${dir}/`))) yield file;
        }
    }
}

/**
 * The report for a failing run: one `path:line  (rule) message` line a
 * finding, then a summary that stands alone (a CI log shows the tail).
 *
 * @param {Array<Finding & { path: string }>} findings
 */
export function formatReport(findings) {
    if (findings.length === 0) return '';
    const files = [...new Set(findings.map((f) => f.path))];
    return [
        ...findings.map((f) => `${f.path}:${f.line}  (${f.rule}) ${f.message}`),
        '',
        `doc-followups: ${findings.length} finding(s) in ${files.length} doc(s): ${files.join(', ')}.`,
        'Work a doc leaves undone goes under its ## Open items, each bullet opening with its ticket (#1234) or none (<reason>),',
        'and every design doc has that section, a doc that leaves nothing undone with - none (nothing left undone: <why>);',
        'a marker word that names something rather than undone work goes in scripts/doc-followups/allowlist.mjs with a reason.',
        `Re-run: ${COMMAND}`,
    ].join('\n');
}

/**
 * `check.mjs [path...]`: exit 1 on a finding, over every scanned doc or only
 * the paths given.
 *
 * @param {string[]} argv
 * @param {{ root?: string, cwd?: string, log?: (s: string) => void, error?: (s: string) => void, allowlist?: readonly AllowEntry[] }} [options]
 */
export function main(argv, { root = APP_ROOT, cwd = process.cwd(), log = console.log, error = console.error, allowlist } = {}) {
    const paths = argv.filter((arg) => arg !== '--');
    /** @type {Array<Finding & { path: string }>} */
    const findings = [];
    let docs = 0;
    let baselined = 0;
    for (const file of targets(root, paths, cwd)) {
        docs++;
        const path = relative(root, file).split(sep).join('/');
        const text = readFileSync(file, 'utf8');
        baselined += baselineOf(text)?.count ?? 0;
        for (const finding of checkDoc(path, text, { allowlist })) findings.push({ path, ...finding });
    }
    if (findings.length > 0) {
        error(formatReport(findings));
        return 1;
    }
    log(`doc-followups: ${docs} doc(s) clean (${baselined} baselined follow-up(s) left to ticket).`);
    return 0;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
    process.exitCode = main(process.argv.slice(2));
}
