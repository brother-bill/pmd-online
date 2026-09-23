import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { INTRO_BGM } from './music-registry';
import { TITLE_INTRO_SECONDS, titleIntroSongPath } from './title-registry';

/**
 * The intro film's edit list against the app's own contract for it.
 *
 * `scripts/title-capture/edit.json` cuts the film; `title-registry.ts` and
 * `INTRO_BGM` say what the film IS. On 2026-09-23 the edit list swapped the
 * song and stretched the film from 19 s to 44.5 s while the registry kept
 * its word, and nothing noticed — two sources of truth, no check between
 * them. This reads the real file, parsed the way `stitch-plan.mjs` parses
 * it (plain JSON; its `$comment` is an ordinary array), so the next drift
 * goes red in `pnpm run test` instead of on the title screen.
 */

const EDIT_JSON = ['scripts/title-capture/edit.json', 'apps/pmd-online/scripts/title-capture/edit.json']
    .map(p => join(process.cwd(), p))
    .find(existsSync)!;

interface EditList {
    duration: number;
    ending: { color: string };
    song: { url: string };
}

function editList(): EditList {
    return JSON.parse(readFileSync(EDIT_JSON, 'utf-8')) as EditList;
}

describe('scripts/title-capture/edit.json keeps the title-intro contract', () => {
    it('is found from the app root', () => {
        expect(EDIT_JSON, 'scripts/title-capture/edit.json not found from the app root').toBeTruthy();
    });

    it('runs exactly TITLE_INTRO_SECONDS', () => {
        expect(
            editList().duration,
            `edit.json "duration" must equal TITLE_INTRO_SECONDS (${TITLE_INTRO_SECONDS}) in title-registry.ts — ` +
                'changing the film length is a deliberate edit to both files',
        ).toBe(TITLE_INTRO_SECONDS);
    });

    it("is cut to INTRO_BGM's track", () => {
        const song = titleIntroSongPath();
        expect(
            editList().song.url.endsWith(`/${song}`),
            `edit.json "song.url" must end with /${song} (INTRO_BGM = '${INTRO_BGM}' in music-registry.ts) — ` +
                'changing the intro song is a deliberate edit to both files',
        ).toBe(true);
    });

    it('ends in white, which TitleScene fades in from', () => {
        expect(editList().ending.color, 'edit.json "ending.color" must be white — the title screen fades in from white').toBe(
            'white',
        );
    });
});
