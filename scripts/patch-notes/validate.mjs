#!/usr/bin/env node
/**
 * Checks docs/patch-notes/ before anything is published from it.
 *
 *   node scripts/patch-notes/validate.mjs        (pnpm run validate:patch-notes)
 *
 * Every note's frontmatter parses and has the fields the publish script and
 * the api-time mirror rely on; every tag matches the release train's
 * `YYYY.MM.DD+sha7` and agrees with its own date and sha; tags are unique;
 * every `pmdSha` is a commit in this repository, and the pins form one line
 * with each `previousTag` naming the note before it. The body is held to the
 * house rules for patch notes: ## Added / Changed / Fixed only, 80–250 words
 * (shorter only when marked `internal: true`), and none of the internal
 * vocabulary players should never see — hashes, paths, ticket numbers.
 *
 * Exits 1 with one line per problem; prints the period table on success.
 */

import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { checkNote, checkSet, inHistoryOrder, readNotes, wordCount } from './notes.mjs';

const APP_DIR = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
export const NOTES_DIR = join(APP_DIR, 'docs', 'patch-notes');

/** Parsed, checked, history-ordered notes plus every problem found. */
export function validateNotes(dir = NOTES_DIR, repoDir = APP_DIR) {
    const notes = readNotes(dir);
    const problems = [];
    for (const n of notes) {
        for (const p of checkNote(n.file, n)) problems.push(`${n.file}: ${p}`);
    }
    const { ordered, problems: gitProblems } = inHistoryOrder(notes, repoDir);
    problems.push(...gitProblems);
    if (gitProblems.length === 0) problems.push(...checkSet(ordered));
    return { notes: ordered, problems };
}

function main() {
    const { notes, problems } = validateNotes();
    if (problems.length) {
        for (const p of problems) console.error(`✗ ${p}`);
        console.error(`\n${problems.length} problem(s) in ${notes.length} note(s).`);
        process.exit(1);
    }
    for (const n of notes) {
        const words = String(wordCount(n.body)).padStart(3);
        const kind = n.fields.period === 'release' ? 'release' : n.fields.period;
        console.log(
            `${n.fields.tag.padEnd(19)} ${kind.padEnd(8)} ${n.fields.pmdSha.slice(
                0,
                8,
            )} ${words}w  ${n.fields.title}`,
        );
    }
    console.log(`\n✓ ${notes.length} patch notes valid.`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main();
