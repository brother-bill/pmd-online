import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { INTRO_BGM } from './music-registry';
import { TITLE_FILM_CUT, TITLE_INTRO_SECONDS, TITLE_SCREEN_FILM_CUT, TITLE_SCREEN_LOOP_FRAMES, titleIntroSongPath } from './title-registry';
import { TITLE_BGM, musicTrackPath } from './music-registry';

/**
 * The intro film's cut against the app's own contract for it.
 *
 * `scripts/title-film/film.json` cuts the film (`cuts[TITLE_FILM_CUT]`);
 * `title-registry.ts` and `INTRO_BGM` say what the film IS. On 2026-09-23
 * the edit list swapped the song and stretched the film from 19 s to 44.5 s
 * while the registry kept its word, and nothing noticed — two sources of
 * truth, no check between them. This reads the real file, so the next drift
 * goes red in `pnpm run test` instead of on the title screen.
 */

const FILM_JSON = ['scripts/title-film/film.json', 'apps/pmd-online/scripts/title-film/film.json']
    .map(p => join(process.cwd(), p))
    .find(existsSync)!;

interface Cut {
    duration: number;
    ending?: { color: string };
    song: { url: string };
}

function editList(): Cut {
    const film = JSON.parse(readFileSync(FILM_JSON, 'utf-8')) as { cuts: Record<string, Cut> };
    return film.cuts[TITLE_FILM_CUT];
}

function titleLoop(): Cut {
    const film = JSON.parse(readFileSync(FILM_JSON, 'utf-8')) as { cuts: Record<string, Cut> };
    return film.cuts[TITLE_SCREEN_FILM_CUT];
}

describe('scripts/title-film/film.json keeps the title-intro contract', () => {
    it('is found from the app root', () => {
        expect(FILM_JSON, 'scripts/title-film/film.json not found from the app root').toBeTruthy();
        expect(editList(), `film.json has no cut "${TITLE_FILM_CUT}" (TITLE_FILM_CUT)`).toBeTruthy();
    });

    it('runs exactly TITLE_INTRO_SECONDS', () => {
        expect(
            editList().duration,
            `film.json cuts.${TITLE_FILM_CUT}.duration must equal TITLE_INTRO_SECONDS (${TITLE_INTRO_SECONDS}) in title-registry.ts — ` +
                'changing the film length is a deliberate edit to both files',
        ).toBe(TITLE_INTRO_SECONDS);
    });

    it("is cut to INTRO_BGM's track", () => {
        const song = titleIntroSongPath();
        expect(
            editList().song.url.endsWith(`/${song}`),
            `film.json cuts.${TITLE_FILM_CUT}.song.url must end with /${song} (INTRO_BGM = '${INTRO_BGM}' in music-registry.ts) — ` +
                'changing the intro song is a deliberate edit to both files',
        ).toBe(true);
    });

    it('ends in white, which TitleScene fades in from', () => {
        expect(editList().ending?.color, `film.json cuts.${TITLE_FILM_CUT}.ending.color must be white — the title screen fades in from white`).toBe(
            'white',
        );
    });

    it("loops the title screen to TITLE_BGM's track", () => {
        // The title loop ships without sound (MusicService plays TITLE_BGM),
        // but it is cut to that song's length, so it must be that song.
        const loop = titleLoop();
        expect(loop, `film.json has no cut "${TITLE_SCREEN_FILM_CUT}"`).toBeTruthy();
        expect(loop.song.url.endsWith(`/${musicTrackPath(TITLE_BGM)}`), `cuts.${TITLE_SCREEN_FILM_CUT}.song.url must be TITLE_BGM's track`).toBe(true);
    });

    it('runs the title loop exactly TITLE_SCREEN_LOOP_FRAMES', () => {
        // film.json writes the length in seconds (5 decimals); the loop is a
        // whole number of 60 fps frames, the song's length.
        expect(Math.round(titleLoop().duration * 60), `cuts.${TITLE_SCREEN_FILM_CUT}.duration × 60 must be TITLE_SCREEN_LOOP_FRAMES`).toBe(TITLE_SCREEN_LOOP_FRAMES);
    });
});
