#!/usr/bin/env node
/**
 * Publish the backfilled patch notes as tags + GitHub Releases on pmd-online.
 *
 * The owner runs this, once, with their own `gh` login. Nothing else can: the
 * notes were written by agents that hold no GitHub write credential, and the
 * release tagger in singularity only covers releases from the day it landed.
 *
 *   node scripts/patch-notes/publish-backfill.mjs --dry-run   # the plan, writes nothing
 *   node scripts/patch-notes/publish-backfill.mjs             # tag + publish what is missing
 *   node scripts/patch-notes/publish-backfill.mjs --update    # …and rewrite existing releases
 *
 * Flags:
 *   --dry-run      read-only `gh` calls only; prints what each note would do
 *   --update       an existing release gets this note's title and body, and is
 *                  published if it was a draft (without it, existing releases
 *                  are skipped)
 *   --repo <o/r>   default brother-bill/pmd-online
 *   --only <tag>   just this note (repeatable)
 *
 * For each note, oldest first so the Releases page reads in history order:
 *
 * 1. The tag: created at `pmdSha` as a lightweight ref, like the tagger's.
 *    Already there at that SHA → fine. Already there at ANOTHER SHA → the note
 *    is skipped and reported; a tag players may have seen is never moved, and
 *    `--update` does not change that.
 * 2. The release: created PUBLISHED, titled and bodied from the note. The
 *    api-time sync mirrors published releases, so that is what makes a note
 *    show up in game; a draft would sit there unseen.
 *
 * "Latest" goes to the newest note only, and only when no newer, non-backfill
 * release is already published — backfilling history must not steal the badge
 * from the current release.
 *
 * The notes are validated first (validate.mjs) and nothing is sent if any fails.
 * Node builtins + `gh` only.
 */

import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

import { validateNotes } from './validate.mjs';

export const DEFAULT_REPO = 'brother-bill/pmd-online';

/** Appended to every release body, so a reader knows when it was written. */
export const BACKFILL_FOOTER =
    '_Written after the fact from the development history, when patch notes began._';

export function releaseBody(note) {
    return `${note.body.trim()}\n\n---\n\n${BACKFILL_FOOTER}\n`;
}

/**
 * What to do for one note, from what GitHub already has. Pure.
 *
 * `tagSha` is the commit the tag points at, or null when there is no tag;
 * `release` the existing release for the tag ({ id, draft, name, body }), or null.
 */
export function planNote(note, { tagSha, release }, { update }) {
    const want = note.fields.pmdSha;
    if (tagSha && tagSha !== want) {
        return {
            action: 'conflict',
            why: `tag exists at ${tagSha.slice(0, 7)}, note pins ${want.slice(0, 7)}`,
        };
    }
    const tag = tagSha ? 'exists' : 'create';
    if (!release) return { action: 'create', tag };
    const same = release.name === note.fields.title && release.body === releaseBody(note);
    if (!update) {
        return {
            action: 'skip',
            tag,
            why: release.draft
                ? 'a DRAFT release exists — --update replaces it with this note and publishes it'
                : 'a published release exists',
        };
    }
    if (same && !release.draft) return { action: 'skip', tag, why: 'already up to date' };
    return { action: 'update', tag, publish: release.draft };
}

// --------------------------------------------------------------------- gh I/O

function gh(args, input) {
    return execFileSync('gh', args, {
        encoding: 'utf8',
        input,
        stdio: ['pipe', 'pipe', 'pipe'],
        maxBuffer: 64 * 1024 * 1024,
    });
}

function ghJson(args, input) {
    return JSON.parse(gh(args, input));
}

function isNotFound(err) {
    return /HTTP 404|Not Found/.test(`${err.stderr ?? ''}${err.message ?? ''}`);
}

/** Commit a tag points at (dereferencing an annotated tag), or null. */
function tagCommit(repo, tag) {
    let ref;
    try {
        ref = ghJson(['api', `repos/${repo}/git/ref/tags/${tag}`]);
    } catch (err) {
        if (isNotFound(err)) return null;
        throw err;
    }
    // `git/ref/tags/X` also prefix-matches, returning an array — exact only.
    if (Array.isArray(ref)) {
        ref = ref.find(r => r.ref === `refs/tags/${tag}`);
        if (!ref) return null;
    }
    let obj = ref.object;
    while (obj.type === 'tag') {
        obj = ghJson(['api', `repos/${repo}/git/tags/${obj.sha}`]).object;
    }
    return obj.sha;
}

/**
 * Every release on the repo, drafts included. `/releases/tags/{tag}` never
 * returns a draft, so the list is the only way to see the tagger's drafts.
 */
function allReleases(repo) {
    const pages = ghJson(['api', '--paginate', '--slurp', `repos/${repo}/releases?per_page=100`]);
    return pages.flat();
}

function allReleasesCompat(repo) {
    try {
        return allReleases(repo);
    } catch (err) {
        // gh before 2.48 has no --slurp; page by hand.
        if (!/unknown flag: --slurp/.test(`${err.stderr ?? ''}`)) throw err;
        const out = [];
        for (let page = 1; ; page++) {
            const batch = ghJson(['api', `repos/${repo}/releases?per_page=100&page=${page}`]);
            out.push(...batch);
            if (batch.length < 100) return out;
        }
    }
}

function createTag(repo, tag, sha) {
    ghJson(
        ['api', '-X', 'POST', `repos/${repo}/git/refs`, '--input', '-'],
        JSON.stringify({ ref: `refs/tags/${tag}`, sha }),
    );
}

function createRelease(repo, note, latest) {
    return ghJson(
        ['api', '-X', 'POST', `repos/${repo}/releases`, '--input', '-'],
        JSON.stringify({
            tag_name: note.fields.tag,
            name: note.fields.title,
            body: releaseBody(note),
            draft: false,
            prerelease: false,
            make_latest: latest ? 'true' : 'false',
        }),
    );
}

function updateRelease(repo, id, note, latest) {
    return ghJson(
        ['api', '-X', 'PATCH', `repos/${repo}/releases/${id}`, '--input', '-'],
        JSON.stringify({
            tag_name: note.fields.tag,
            name: note.fields.title,
            body: releaseBody(note),
            draft: false,
            make_latest: latest ? 'true' : 'false',
        }),
    );
}

// ----------------------------------------------------------------------- main

function parseArgs(argv) {
    const opts = { dryRun: false, update: false, repo: DEFAULT_REPO, only: [] };
    for (let i = 0; i < argv.length; i++) {
        const a = argv[i];
        if (a === '--dry-run') opts.dryRun = true;
        else if (a === '--update') opts.update = true;
        else if (a === '--repo') opts.repo = argv[++i];
        else if (a === '--only') opts.only.push(argv[++i]);
        else if (a === '--help' || a === '-h') {
            console.log(
                'usage: publish-backfill.mjs [--dry-run] [--update] [--repo owner/name] [--only <tag>]…',
            );
            process.exit(0);
        } else throw new Error(`unknown argument ${a}`);
    }
    if (!/^[\w.-]+\/[\w.-]+$/.test(opts.repo ?? '')) throw new Error('--repo wants owner/name');
    return opts;
}

function main() {
    const opts = parseArgs(process.argv.slice(2));

    const { notes, problems } = validateNotes();
    if (problems.length) {
        for (const p of problems) console.error(`✗ ${p}`);
        console.error('\nThe notes do not validate; nothing was sent. Fix them and re-run.');
        process.exit(1);
    }
    const unknown = opts.only.filter(t => !notes.some(n => n.fields.tag === t));
    if (unknown.length) throw new Error(`--only names no note: ${unknown.join(', ')}`);
    const chosen = opts.only.length ? notes.filter(n => opts.only.includes(n.fields.tag)) : notes;

    console.log(`${opts.dryRun ? 'DRY RUN — ' : ''}${chosen.length} note(s) → ${opts.repo}\n`);

    const releases = allReleasesCompat(opts.repo);
    const byTag = new Map(releases.map(r => [r.tag_name, r]));
    const backfillTags = new Set(notes.map(n => n.fields.tag));
    const newest = notes[notes.length - 1];
    // A published release that is not ours means the train has taken over:
    // leave "Latest" where it is.
    const trainHasPublished = releases.some(r => !r.draft && !backfillTags.has(r.tag_name));

    const tally = { create: 0, update: 0, skip: 0, conflict: 0 };
    for (const note of chosen) {
        const tag = note.fields.tag;
        const existing = byTag.get(tag) ?? null;
        const plan = planNote(
            note,
            { tagSha: tagCommit(opts.repo, tag), release: existing },
            { update: opts.update },
        );
        const latest = note === newest && !trainHasPublished;
        tally[plan.action]++;

        const label = `${tag.padEnd(19)} ${note.fields.pmdSha.slice(0, 7)}`;
        const tagWord = plan.tag === 'create' ? 'tag + ' : '';
        if (plan.action === 'conflict' || plan.action === 'skip') {
            console.log(`${label}  ${plan.action.toUpperCase().padEnd(8)} ${plan.why}`);
            continue;
        }
        const verb = plan.action === 'create' ? 'CREATE' : plan.publish ? 'PUBLISH' : 'UPDATE';
        console.log(
            `${label}  ${verb.padEnd(8)} ${tagWord}release "${note.fields.title}"${
                latest ? ' [latest]' : ''
            }`,
        );
        if (opts.dryRun) continue;

        if (plan.tag === 'create') createTag(opts.repo, tag, note.fields.pmdSha);
        const r =
            plan.action === 'create'
                ? createRelease(opts.repo, note, latest)
                : updateRelease(opts.repo, existing.id, note, latest);
        console.log(`${' '.repeat(label.length)}  → ${r.html_url}`);
    }

    console.log(
        `\n${opts.dryRun ? 'Would do' : 'Done'}: ${tally.create} create, ${tally.update} update, ` +
            `${tally.skip} skip, ${tally.conflict} conflict.`,
    );
    if (tally.conflict) {
        console.log(
            'Conflicts name a tag that already points elsewhere; those notes were not published.',
        );
        process.exitCode = 2;
    }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
    try {
        main();
    } catch (err) {
        console.error(`✗ ${err.stderr?.toString().trim() || err.message}`);
        process.exit(1);
    }
}
