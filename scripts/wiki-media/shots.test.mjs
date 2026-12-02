/**
 * The shot table against the app's picture list (`WIKI_MEDIA`), offline:
 * every picture has exactly one shot of its kind, a loop says where its
 * poster comes from, a still cut from a clip names a loop filmed before it
 * in the same session, and every capture is the size the app reserves for
 * it. `pnpm run test:wiki-media` (part of `pnpm run test`).
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { WIKI_MEDIA } from '../../src/app/features/wiki/wiki-media.ts';
import { FILM_FPS, LOOP_FPS, MAX_SHOTS, SESSIONS, SHOTS, VIEWPORT } from './shots.mjs';

test('one shot per picture, of the same kind, and no more than the cap', () => {
    const shots = SHOTS.map(shot => [shot.id, shot.kind]).sort();
    const media = Object.values(WIKI_MEDIA).map(row => [row.id, row.kind]).sort();
    assert.deepEqual(shots, media);
    assert.ok(SHOTS.length <= MAX_SHOTS, `${SHOTS.length} shots, over ${MAX_SHOTS}`);
    assert.equal(new Set(SHOTS.map(shot => shot.id)).size, SHOTS.length);
});

test('every capture is the size the page reserves for it', () => {
    for (const row of Object.values(WIKI_MEDIA)) {
        assert.deepEqual({ width: row.width, height: row.height }, VIEWPORT, row.id);
    }
});

test('a loop names its poster frame, and a cut still names a loop filmed before it', () => {
    for (const session of SESSIONS) {
        const filmed = new Set();
        for (const shot of session.shots) {
            assert.equal(typeof shot.stage, 'function', shot.id);
            if (shot.kind === 'loop') {
                assert.equal(typeof shot.film, 'function', shot.id);
                assert.ok(Number.isFinite(shot.posterAt) && shot.posterAt >= 0, `${shot.id} has no posterAt`);
                filmed.add(shot.id);
            } else if (shot.fromClip) {
                assert.ok(filmed.has(shot.fromClip.shot), `${shot.id} is cut from ${shot.fromClip.shot}, not filmed before it in ${session.id}`);
            }
        }
    }
});

test('the film is rendered at a whole multiple of the loop’s frame rate', () => {
    // Otherwise the encoder keeps an uneven pick of frames and the motion stutters.
    assert.equal(FILM_FPS % LOOP_FPS, 0, `${FILM_FPS} fps of film into ${LOOP_FPS} fps loops`);
});
