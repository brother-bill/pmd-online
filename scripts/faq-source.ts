/**
 * Where the data generators find their Explorers of Sky reference text.
 *
 * Those references are other people's writing (community guides from GameFAQs
 * and a pasted web move reference), so the repository does not carry them.
 * The tables generated from them ARE committed, so nobody needs these files to
 * build, test or play the game: they matter only to re-run a generator.
 *
 * Keep a local copy in docs/faq/ (gitignored apart from its README), or point
 * PMD_FAQ_DIR at a folder holding the same file names. docs/faq/README.md
 * lists each file, its author and where to find it.
 */
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export type FaqFile =
    | 'dungeon-pokemon.txt'
    | 'eos-egg-moves.csv'
    | 'eos-exclusive-items.wiki.json'
    | 'evolution.txt'
    | 'iq skill.txt'
    | 'learnset-guide.txt'
    | 'owner-egg-moves.txt'
    | 'pmd-eos-moves.raw.txt'
    | 'recruitment.txt';

const DEFAULT_DIR = join(dirname(fileURLToPath(import.meta.url)), '..', 'docs', 'faq');

/** The local copy's path, or an error that says how to get one. */
export function faqSourcePath(file: FaqFile): string {
    const dir = process.env['PMD_FAQ_DIR'] ? resolve(process.env['PMD_FAQ_DIR']) : DEFAULT_DIR;
    const path = join(dir, file);
    if (!existsSync(path)) {
        throw new Error(
            `Missing reference text: ${path}\n` +
            'It is third-party writing and is not committed. Save your own copy there, or set ' +
            'PMD_FAQ_DIR to the folder that has it. docs/faq/README.md says which guide it is.',
        );
    }
    return path;
}

export function readFaqSource(file: FaqFile): string {
    return readFileSync(faqSourcePath(file), 'utf8');
}
