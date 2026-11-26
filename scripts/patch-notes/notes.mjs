/**
 * The backfilled patch notes in docs/patch-notes/ — reading and checking them.
 *
 * Shared by `validate.mjs` (the check) and `publish-backfill.mjs` (the owner's
 * one-off publish), so both agree on what a note is. Node builtins only, like
 * the other scripts here.
 *
 * A note is a markdown file named `<tag>.md` with a flat frontmatter block:
 *
 *   ---
 *   tag: 2026.09.12+ccd41da
 *   date: 2026-09-12
 *   pmdSha: <40-char pmd-online commit the tag points at>
 *   pmdShaBeforeScrub: <40-char pre-2026-10-17 pmd-online sha>     (monthly notes only)
 *   singularitySha: <40-char singularity release commit>   (release notes only)
 *   sha7Source: singularity | pmd-online
 *   period: release | YYYY-MM
 *   previousTag: <the note before this one>                (all but the first)
 *   title: "September 12, 2026 — …"
 *   source: backfill
 *   internal: true      (optional) nothing a player could see; a short note
 *   short: true         (optional) one or two small changes; under 80 words
 *                       is the honest length, and padding it would not be
 *   ---
 *
 * The tag is the release train's version string, `YYYY.MM.DD+<sha7>`
 * (guidelines/workflow/release-train.md in singularity). For a release,
 * sha7 is the singularity release commit and the date its UTC committer
 * date — exactly what the tagger would have produced. Monthly notes predate
 * the train, so there is no singularity commit to name: sha7 is the month's
 * last pmd-online commit and the date is that commit's, and `sha7Source:
 * pmd-online` says so.
 */

import { execFileSync } from 'node:child_process';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

/** Same pattern the release tagger (singularity scripts/pmd-release.mjs) owns. */
export const VERSION_TAG = /^(\d{4})\.(\d{2})\.(\d{2})\+([0-9a-f]{7})$/;

export const HEADINGS = ['Added', 'Changed', 'Fixed'];
export const MIN_WORDS = 80;
export const MAX_WORDS = 250;

const REQUIRED = ['tag', 'date', 'pmdSha', 'sha7Source', 'period', 'title', 'source'];
const KNOWN = new Set([...REQUIRED, 'singularitySha', 'pmdShaBeforeScrub', 'previousTag', 'internal', 'short']);

/**
 * Words a player-facing note must never contain: internal names, ticket and
 * PR numbers, hashes, paths. Each entry is [pattern, why].
 */
const FORBIDDEN = [
    [/\bfleet\b/i, 'internal name "fleet"'],
    [/\bagents?\b/i, 'internal name "agent"'],
    [/\bpull requests?\b|\bPRs?\b/, 'pull-request talk'],
    [/(^|[\s(])#\d+\b/, 'a ticket or PR number'],
    [
        /\b(?=[0-9a-f]*\d)(?=[0-9a-f]*[a-f])[0-9a-f]{7,40}\b/,
        'something that looks like a commit hash',
    ],
    [/\b[\w.-]+\/[\w.-]+\.(ts|js|mjs|json|md|scss|html|png)\b/, 'a file path'],
    [/\b[\w-]+\.(ts|mjs|scss|spec)\b/, 'a file name'],
];

/** Split a note into its frontmatter fields and markdown body. */
export function parseNote(text) {
    const normalized = text.replace(/\r\n/g, '\n');
    const m = /^---\n([\s\S]*?)\n---\n?([\s\S]*)$/.exec(normalized);
    if (!m) throw new Error('no frontmatter block');
    const fields = {};
    for (const [i, line] of m[1].split('\n').entries()) {
        if (line.trim() === '') continue;
        const kv = /^([A-Za-z][\w]*):\s*(.*)$/.exec(line);
        if (!kv) throw new Error(`frontmatter line ${i + 1} is not "key: value": ${line}`);
        const [, key, raw] = kv;
        if (key in fields) throw new Error(`frontmatter repeats "${key}"`);
        fields[key] = unquote(raw.trim());
    }
    return { fields, body: m[2].trim() };
}

function unquote(raw) {
    if (raw.length >= 2 && raw.startsWith('"') && raw.endsWith('"')) {
        return JSON.parse(raw);
    }
    if (raw.length >= 2 && raw.startsWith("'") && raw.endsWith("'")) {
        return raw.slice(1, -1).replace(/''/g, "'");
    }
    if (raw === 'true') return true;
    if (raw === 'false') return false;
    return raw;
}

export function wordCount(body) {
    return body
        .replace(/^#+\s.*$/gm, '')
        .split(/\s+/)
        .filter(w => /[\p{L}\p{N}]/u.test(w)).length;
}

/**
 * Everything that can be checked from the file alone. Returns a list of
 * problems (empty when the note is fine); `file` is the basename.
 */
export function checkNote(file, { fields, body }) {
    const problems = [];
    for (const key of REQUIRED) {
        if (fields[key] === undefined || fields[key] === '') problems.push(`missing ${key}`);
    }
    for (const key of Object.keys(fields)) {
        if (!KNOWN.has(key)) problems.push(`unknown frontmatter field ${key}`);
    }
    if (problems.length) return problems;

    const tag = VERSION_TAG.exec(fields.tag);
    if (!tag) {
        problems.push(`tag ${fields.tag} is not YYYY.MM.DD+sha7`);
    } else {
        if (file !== `${fields.tag}.md`) problems.push(`file should be named ${fields.tag}.md`);
        if (fields.date !== `${tag[1]}-${tag[2]}-${tag[3]}`) {
            problems.push(
                `date ${fields.date} does not match the tag's ${tag[1]}-${tag[2]}-${tag[3]}`,
            );
        }
        // pmd-online's history was rewritten on 2026-10-17 (records/reference/history-scrub): every sha
        // changed but the tags kept their names, so a monthly tag's sha7 names the commit as it was.
        const named = fields.sha7Source === 'singularity' ? fields.singularitySha : (fields.pmdShaBeforeScrub ?? fields.pmdSha);
        if (typeof named === 'string' && named.slice(0, 7) !== tag[4]) {
            problems.push(`tag sha7 ${tag[4]} is not the ${fields.sha7Source} sha's`);
        }
    }
    if (!/^[0-9a-f]{40}$/.test(fields.pmdSha)) problems.push('pmdSha is not a full sha');
    if (fields.pmdShaBeforeScrub !== undefined && !/^[0-9a-f]{40}$/.test(fields.pmdShaBeforeScrub)) {
        problems.push('pmdShaBeforeScrub is not a full sha');
    }
    if (fields.source !== 'backfill') problems.push('source must be "backfill"');
    if (fields.sha7Source === 'singularity') {
        if (!/^[0-9a-f]{40}$/.test(fields.singularitySha ?? '')) {
            problems.push('a release note needs a full singularitySha');
        }
        if (fields.period !== 'release') problems.push('a release note has period: release');
    } else if (fields.sha7Source === 'pmd-online') {
        if (fields.singularitySha !== undefined) {
            problems.push('a monthly note has no singularitySha');
        }
        if (!/^\d{4}-\d{2}$/.test(fields.period) || !fields.date.startsWith(fields.period)) {
            problems.push(`period ${fields.period} is not the month of ${fields.date}`);
        }
    } else {
        problems.push(`sha7Source must be singularity or pmd-online, not ${fields.sha7Source}`);
    }
    if (fields.previousTag !== undefined && !VERSION_TAG.test(fields.previousTag)) {
        problems.push(`previousTag ${fields.previousTag} is not a version tag`);
    }
    for (const flag of ['internal', 'short']) {
        if (fields[flag] !== undefined && fields[flag] !== true) {
            problems.push(`${flag} is either true or absent`);
        }
    }
    if (/TODO/.test(fields.title) || /\bTODO\b/.test(body)) problems.push('still has a TODO');

    const headings = [...body.matchAll(/^(#+)\s+(.*)$/gm)];
    let last = -1;
    for (const [, hashes, text] of headings) {
        const at = HEADINGS.indexOf(text.trim());
        if (hashes !== '##' || at === -1) {
            problems.push(`heading "${hashes} ${text}" is not ## ${HEADINGS.join(' / ')}`);
        } else if (at <= last) {
            problems.push(`## ${text} is out of order or repeated`);
        } else {
            last = at;
        }
    }
    const words = wordCount(body);
    if (words > MAX_WORDS) problems.push(`${words} words, more than ${MAX_WORDS}`);
    if (words < MIN_WORDS && fields.internal !== true && fields.short !== true) {
        problems.push(
            `${words} words, fewer than ${MIN_WORDS} (mark internal: true or short: true if that is honest)`,
        );
    }
    for (const [pattern, why] of FORBIDDEN) {
        const hit = pattern.exec(`${fields.title}\n${body}`);
        if (hit) problems.push(`contains ${why}: "${hit[0].trim()}"`);
    }
    return problems;
}

/** Every `*.md` in `dir` except the README, parsed. Throws on unparseable files. */
export function readNotes(dir) {
    return readdirSync(dir)
        .filter(f => f.endsWith('.md') && f !== 'README.md')
        .sort()
        .map(file => {
            try {
                return { file, ...parseNote(readFileSync(join(dir, file), 'utf8')) };
            } catch (err) {
                throw new Error(`${file}: ${err.message}`, { cause: err });
            }
        });
}

/**
 * Checks that span the set: unique tags, a `previousTag` chain that names the
 * note before each one in history order. `notes` must already be oldest first.
 */
export function checkSet(notes) {
    const problems = [];
    const seen = new Map();
    for (const n of notes) {
        const other = seen.get(n.fields.tag);
        if (other) problems.push(`${n.file}: tag ${n.fields.tag} also used by ${other}`);
        seen.set(n.fields.tag, n.file);
    }
    const shas = new Map();
    for (const n of notes) {
        const other = shas.get(n.fields.pmdSha);
        if (other) problems.push(`${n.file}: pmdSha is also ${other}'s — nothing new to note`);
        shas.set(n.fields.pmdSha, n.file);
    }
    notes.forEach((n, i) => {
        const expected = i === 0 ? undefined : notes[i - 1].fields.tag;
        if (n.fields.previousTag !== expected) {
            problems.push(
                `${n.file}: previousTag is ${
                    n.fields.previousTag ?? '(none)'
                }, the note before it is ${expected ?? '(none)'}`,
            );
        }
    });
    return problems;
}

function git(cwd, ...args) {
    return execFileSync('git', args, {
        cwd,
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'pipe'],
    }).trim();
}

/**
 * Git-backed checks, and the notes put in history order (oldest first).
 *
 * Every `pmdSha` must be a commit in `repoDir`, and the pins must form one
 * line — each note's commit an ancestor of the next — because a note covers
 * "everything since the note before it". The order is by ancestor count, which
 * on a line is the history order and, unlike dates, cannot tie.
 */
export function inHistoryOrder(notes, repoDir) {
    const problems = [];
    const counted = [];
    for (const n of notes) {
        try {
            git(repoDir, 'cat-file', '-e', `${n.fields.pmdSha}^{commit}`);
            counted.push({
                n,
                depth: Number(git(repoDir, 'rev-list', '--count', n.fields.pmdSha)),
            });
        } catch {
            problems.push(
                `${n.file}: pmdSha ${n.fields.pmdSha} is not a commit in this repository`,
            );
        }
    }
    counted.sort((a, b) => a.depth - b.depth);
    for (let i = 1; i < counted.length; i++) {
        const [a, b] = [counted[i - 1].n, counted[i].n];
        try {
            git(repoDir, 'merge-base', '--is-ancestor', a.fields.pmdSha, b.fields.pmdSha);
        } catch {
            problems.push(`${b.file}: its pmdSha does not descend from ${a.file}'s`);
        }
    }
    return { ordered: counted.map(c => c.n), problems };
}
