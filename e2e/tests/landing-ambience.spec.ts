import { test, expect } from '../helpers/fixtures';
import type { Page } from '@playwright/test';
import { HUB_ENTRY_BEATS, enterSouth } from '../helpers/boot';
import { nextFrame, requirePlayerPos, waitForPlayerControl, walkIntoExit } from '../helpers/walk';

/**
 * The Landing's sea goes when the Landing does, the square's music comes
 * back, and the sea follows the volume sliders (owner playtest 2026-11-29,
 * live build 2026.11.29+1c3040c: "when I leave the whiscash landing spot
 * back to pokemon square, the ambient noises remain, and the pokemon square
 * music never comes in. the ambient noises is loud in the landing zone and
 * in the lake even though master volume is at 10%").
 *
 * The unit specs own the rules (`ambience.service.spec.ts`: a claim is its
 * scene visit's, the gain is a track's base × level × master × music, a
 * tenth at master 10%). What only a browser has is the SEAM: a real 0 ms
 * Phaser transition, where the square inits and creates BEFORE the Landing
 * shuts down, and real GainNodes on a running AudioContext. Before the fix
 * the square asked for its track while the sea was still claimed and played
 * the sea's; this walks that exit and reads what is sounding through
 * `__pmdTestApi.audioState()`, every wait on state, never on a timer.
 *
 * The save has heard the sea (`act2.sea-sound`), which is what makes the
 * Landing claim it on arrival (`LandingScene.beforeDistrictMusic`). The road
 * home is WALKED into, as `landing-round-trip` does it, from a point the
 * walker is placed at below the north opening.
 *
 * The sliders are localStorage, which `resetGame` does not clear, so the
 * test puts back the mix it found.
 */

const SEA_SOUND_BEAT = 'act2.sea-sound';
/** The Landing's top of the beach path, below the north opening's exit rect (`landing-round-trip`). */
const BELOW_THE_OPENING = { x: 480, y: 76 };
/** Gains are floats off a GainNode: equal to five places. */
const GAIN_DIGITS = 5;

interface AudioState {
    mix: { graph: string; master: number; music: number; sfx: number };
    musicBase: number;
    music: { track: string | null; playing: boolean; routed: boolean; fading: boolean; gain: number };
    ambience: {
        claims: string[];
        placeMusic: string | null;
        current: string | null;
        loops: { id: string; playing: boolean; routed: boolean; fading: boolean; gain: number; level: number }[];
    };
    mapMusic: string | null;
}

function audioState(page: Page): Promise<AudioState> {
    return page.evaluate(() => (window as any).__pmdTestApi.audioState());
}

/** Move the sliders as the Audio dialog does. */
async function setMix(page: Page, mix: { master?: number; music?: number; sfx?: number }): Promise<void> {
    await page.evaluate(next => (window as any).__pmdTestApi.audioMix(next), mix);
}

/** The sea's loop at rest (sounding, routed, no fade) at `gain`, read in the page each frame. */
async function waitForSeaAt(page: Page, gain: number, label: string): Promise<void> {
    try {
        await page.waitForFunction(
            ({ want, digits }) => {
                const state = (window as any).__pmdTestApi.audioState();
                const sea = state.ambience.loops.find((loop: { id: string }) => loop.id === 'beach-waves');
                return !!sea && sea.playing && sea.routed && !sea.fading &&
                    Math.abs(sea.gain - want) < 0.5 * 10 ** -digits;
            },
            { want: gain, digits: GAIN_DIGITS },
            { timeout: 30_000, polling: 'raf' },
        );
    } catch (cause) {
        throw new Error(`${label}: the sea never settled at ${gain}; ${JSON.stringify(await audioState(page))}`, { cause });
    }
}

test.describe('the Landing\'s sea', () => {
    test.use({ resetOptions: { beats: [...HUB_ENTRY_BEATS, SEA_SOUND_BEAT] } });

    test('stops when the Landing is left, the square\'s music comes back, and it follows master × music', async ({ game }) => {
        await game.skipWithoutAssets();
        const { page } = game;
        const found = (await audioState(page)).mix;
        try {
            // A gesture gets the graph running (`AudioGraphService.unlock`),
            // which is what puts levels on GainNodes in the first place.
            await page.keyboard.press('Shift');
            await expect.poll(async () => (await audioState(page)).mix.graph).toBe('running');
            await setMix(page, { master: 1, music: 1 });

            await enterSouth(page);
            await waitForPlayerControl(page, 30_000);

            // ── at the Landing: the sea is the place, its track the music ──
            await expect.poll(async () => {
                const state = await audioState(page);
                return { current: state.ambience.current, playing: state.music.playing && state.music.track === state.ambience.placeMusic };
            }, { timeout: 30_000 }).toEqual({ current: 'beach-waves', playing: true });
            const atLanding = await audioState(page);
            expect(atLanding.ambience.placeMusic, 'the sea brings its own track').not.toBeNull();
            const seaTrack = atLanding.ambience.placeMusic!;
            const level = atLanding.ambience.loops.find(loop => loop.id === 'beach-waves')!.level;

            // ── the loop's gain is a track's base × its level × master × music ──
            const full = atLanding.musicBase * level;
            await waitForSeaAt(page, full, 'master 100%, music 100%');
            await setMix(page, { master: 0.1 });
            await waitForSeaAt(page, full * 0.1, 'master 10%');
            const tenth = (await audioState(page)).ambience.loops.find(loop => loop.id === 'beach-waves')!.gain;
            expect(tenth / full, 'master 10% is a tenth of master 100%').toBeCloseTo(0.1, GAIN_DIGITS);
            // The music slider governs it, and muting it silences the loop.
            await setMix(page, { music: 0 });
            await waitForSeaAt(page, 0, 'music muted');
            await setMix(page, { master: 1, music: 1 });
            await waitForSeaAt(page, full, 'back to full');

            // ── the lake opens over the beach: the same song and the same waves go on, nothing starts again ──
            await page.evaluate(() => {
                const proto = HTMLMediaElement.prototype as any;
                (window as any).__starts = [];
                proto.__play = proto.play;
                proto.play = function (this: HTMLMediaElement) {
                    if (/\.mp3/.test(this.src) && !/sound\/battle/.test(this.src)) (window as any).__starts.push(this.src);
                    return proto.__play.call(this);
                };
                void (window as any).__pmdTestApi.openDistrictStation('pond');
            });
            await expect(page.locator('app-pond-overlay')).toBeVisible({ timeout: 30_000 });
            const atLake = await audioState(page);
            expect(atLake.music).toMatchObject({ track: seaTrack, playing: true });
            expect(atLake.ambience.claims).toEqual(['beach-waves']);
            await waitForSeaAt(page, full, 'at the lake, as on the beach');
            await page.keyboard.press('Escape');
            await expect(page.locator('app-pond-overlay')).toBeHidden({ timeout: 15_000 });
            const restarted = await page.evaluate(() => {
                const proto = HTMLMediaElement.prototype as any;
                proto.play = proto.__play;
                return (window as any).__starts as string[];
            });
            // The waves' own seam may start its other element meanwhile; the song never starts again.
            expect(restarted.filter(src => !src.includes('beach-waves'))).toEqual([]);
            await waitForPlayerControl(page, 30_000);

            // ── and home, walked into the north opening ──
            expect(await page.evaluate(p => (window as any).__pmdTestApi.placeWalker(p.x, p.y), BELOW_THE_OPENING)).toBe(true);
            await nextFrame(page);
            await requirePlayerPos(page, 'below the north opening');
            await walkIntoExit(page, 'ArrowUp', 'HubWorldScene');

            // ── in the square: no claim, every loop paused, the square's own track ──
            try {
                await page.waitForFunction(
                    sea => {
                        const state = (window as any).__pmdTestApi.audioState();
                        return state.ambience.claims.length === 0 &&
                            state.ambience.current === null &&
                            state.ambience.loops.every((loop: { playing: boolean }) => !loop.playing) &&
                            state.mapMusic !== null && state.mapMusic !== sea &&
                            state.music.track === state.mapMusic && state.music.playing;
                    },
                    seaTrack,
                    { timeout: 30_000, polling: 'raf' },
                );
            } catch (cause) {
                throw new Error(`the square still sounds of the sea: ${JSON.stringify(await audioState(page))}`, { cause });
            }
            const inSquare = await audioState(page);
            expect(inSquare.ambience.placeMusic).toBeNull();
            expect(inSquare.music.track).not.toBe(seaTrack);
        } finally {
            await setMix(page, { master: found.master, music: found.music, sfx: found.sfx });
        }
    });
});

test.describe('the Landing between the pond and the sea sound', () => {
    test.use({ resetOptions: { beats: [...HUB_ENTRY_BEATS] } });

    test('has the beach\'s song and no waves, on the beach and at the lake', async ({ game }) => {
        await game.skipWithoutAssets();
        const { page } = game;
        await enterSouth(page);
        await waitForPlayerControl(page, 30_000);
        const sound = async () => {
            const { ambience, music } = await audioState(page);
            return { claims: ambience.claims, waves: ambience.current, song: music.track !== null && music.track === ambience.placeMusic };
        };
        const songOnly = { claims: ['beach-song'], waves: null, song: true };
        await expect.poll(sound, { timeout: 30_000 }).toEqual(songOnly);
        await page.evaluate(() => void (window as any).__pmdTestApi.openDistrictStation('pond'));
        await expect(page.locator('app-pond-overlay')).toBeVisible({ timeout: 30_000 });
        expect(await sound()).toEqual(songOnly);
    });
});
