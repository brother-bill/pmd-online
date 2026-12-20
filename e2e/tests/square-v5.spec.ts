import { readFileSync } from 'node:fs';
import path from 'node:path';
import type { Page } from '@playwright/test';
import { test, expect } from '../helpers/fixtures';
import { waitForPlayerControl, walkIntoExit } from '../helpers/walk';
import {
    GUILD_STAIRS_BEAT,
    GUILD_STAIRS_STATION,
    SQUARE_V5_GUILD_BANNER,
    SQUARE_V5_GUILD_STAIRS,
    v5GuildStairsDrawn,
} from '@pmd-app/features/town/scenes/hub-world/square-guild-stairs';

/**
 * Square v5, every player's square (owner 2026-10-23), as a player meets it.
 *
 * The first test is the default itself: a save with no flags, no `?dev` and
 * no pin stands in v5 read off the CDN (the live contract), with no stall
 * where Sudowoodo's stood (his stall moved to the player's base on
 * 2026-11-21, `wares-shelves.spec.ts`): that grass is the guild's stairs now
 * (doc 87 §3.5, G-3), so its prompt is `stairs`. Whether the live contract
 * DRAWS the stairwell is the H2 re-export's to say (`v5GuildStairsDrawn`,
 * its banner), and the test reads the contract it got, as the atlas check
 * does: without the banner the station stands on the stall's old ground,
 * placed from code; with it, the banner stands, and down the stairs from
 * their head is the guild hall, the journey that proves the drawn stairs
 * line up with the code's. That walk ends the test in the hall, which the
 * next reset walks home from. The square-entry smoke (`plot-round-trip`)
 * asserts the same default on the deploy tier.
 *
 * The second is the night and the depth, on a committed fixture
 * (`e2e/fixtures/square-v5/`, cut from the live contract: its real stations
 * and exits, the storage building and counter with their windows, the
 * stall's back and counter (read out, as the live contract's are), three
 * blooms and a bush, on a flat lawn with one
 * plaza lamp), served by `page.route` from a host that does not exist,
 * through the `?square-v5-base` folder rule, so the pixels it measures do
 * not move with the art: Kangaskhan standing in FRONT of the storage it
 * keeps, the night as a light map that lights the leader under a lamp (on
 * the real canvas's pixels), the windows coming on, and the sleeper. The
 * keepers and sleeper are CDN sprites, so both need the assets like every
 * square spec.
 *
 * Trimmed 2026-11-05 (owner-approved test audit): it also re-entered the
 * shipped square to read its cast, checked the same cast standing in v5
 * (the shiny Psyduck in its coat) and walked the west bridge. The cast is
 * `square-v5-layout.spec.ts` ("the whole cast stands on v5…") and the
 * bridge `square-v5-reach.spec.ts` ("from the west exit, holding right
 * alone crosses the west bridge…"), both against the shipped data.
 *
 * The RULES (the contract, depth by foot row, the light map's maths, the
 * window schedule, the plants' motion, the roster) are unit specs beside
 * their code; this is the seam: the contract fetched, the sprites sorted on
 * the real scene, and the light map's pixels on the real canvas.
 */

const ART = 'https://square-v5.e2e.invalid/v5';
const FIXTURE = path.join(__dirname, '../fixtures/square-v5');

interface V5Report {
    layout: string;
    objects: { id: string; depth: number }[];
    night: {
        lightMap: { mode: string; visible: boolean; lit: number };
        windows: { id: string; lit: boolean; level: number; alpha: number }[];
        lamps: { id: string; level: number }[];
    } | null;
    plants: { plants: { id: string; kind: string }[] } | null;
    atlas: string | null;
    textures: { objects: string[]; windows: string[]; plants: string[] };
    stations: { key: string; depth: number | null }[];
    leader: { x: number; y: number; light: { r: number; g: number; b: number } | null } | null;
}

interface HubStations {
    stations: { key: string; x: number; y: number }[];
    prompt: string | null;
    promptReady: boolean;
}

// NOTE: page.evaluate callbacks serialize into the browser — reference the
// hooks via window inside each callback.
const report = (page: Page): Promise<V5Report | null> => page.evaluate(() => (window as any).__pmdTestApi.squareV5());
const hubStations = (page: Page): Promise<HubStations | null> => page.evaluate(() => (window as any).__pmdTestApi.hubStations());

const LIVE_PREFIX = 'https://assets.tahatime.com/feature/hub-world/square-v5';

/**
 * The live contract every player's square is built from, and its sprite
 * atlas's index (`scripts/square_v5_atlas.py`): the hashed names the CDN's
 * `manifest.json` gives (#7222, `square-v5-manifest.ts`), asked for with a
 * query no cache has seen, else the fixed `square-v5.json` and
 * `atlas/square-v5-atlas.json`. Read with `page.request`, which Node sends
 * with no `Origin` (the CDN's origin guard refuses a localhost one, epic 77),
 * and which no context route sees.
 */
async function liveFiles(page: Page): Promise<{ contract: string; atlas: string }> {
    const fixed = { contract: `${LIVE_PREFIX}/square-v5.json`, atlas: `${LIVE_PREFIX}/atlas/square-v5-atlas.json` };
    const res = await page.request.get(`${LIVE_PREFIX}/manifest.json?v=${Date.now()}`);
    if (!res.ok()) return fixed;
    const manifest = (await res.json().catch(() => null)) as { contract?: unknown; atlas?: unknown } | null;
    if (typeof manifest?.contract !== 'string' || !/^square-v5\.[0-9a-f]{8}\.json$/.test(manifest.contract)) return fixed;
    const atlas = typeof manifest.atlas === 'string' ? `${LIVE_PREFIX}/${manifest.atlas}` : fixed.atlas;
    return { contract: `${LIVE_PREFIX}/${manifest.contract}`, atlas };
}

/** FNV-1a 32 of a contract's bytes (BOM dropped), as `square-v5-atlas.ts` fingerprints it. */
function fingerprint(bytes: Buffer): string {
    const body = bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf ? bytes.subarray(3) : bytes;
    let h = 0x811c9dc5;
    for (const byte of body) h = Math.imul(h ^ byte, 0x01000193) >>> 0;
    return h.toString(16).padStart(8, '0');
}

async function serveFixture(page: Page): Promise<void> {
    await page.route(`${ART}/**`, async route => {
        const relative = new URL(route.request().url()).pathname.replace(/^\/v5\//, '');
        const file = path.join(FIXTURE, relative);
        if (!file.startsWith(FIXTURE)) return route.fulfill({ status: 403 });
        try {
            const body = readFileSync(file);
            await route.fulfill({
                status: 200,
                body,
                headers: {
                    'access-control-allow-origin': '*',
                    'content-type': file.endsWith('.json') ? 'application/json' : 'image/png',
                },
            });
        } catch {
            await route.fulfill({ status: 404, headers: { 'access-control-allow-origin': '*' } });
        }
    });
}

async function place(page: Page, x: number, y: number): Promise<void> {
    expect(await page.evaluate(([px, py]) => (window as any).__pmdTestApi.placeWalker(px, py), [x, y])).toBe(true);
}

/** The mean luma (0..255) of the canvas's middle 24×24 px: the camera centres on the leader. */
async function middleLuma(page: Page): Promise<number> {
    const canvas = page.locator('canvas').first();
    const box = (await canvas.boundingBox())!;
    const png = await page.screenshot({
        clip: { x: box.x + box.width / 2 - 12, y: box.y + box.height / 2 - 12, width: 24, height: 24 },
    });
    return page.evaluate(async b64 => {
        const blob = await (await fetch(`data:image/png;base64,${b64}`)).blob();
        const bitmap = await createImageBitmap(blob);
        const c = document.createElement('canvas');
        c.width = bitmap.width;
        c.height = bitmap.height;
        const ctx = c.getContext('2d')!;
        ctx.drawImage(bitmap, 0, 0);
        const { data } = ctx.getImageData(0, 0, c.width, c.height);
        let sum = 0;
        for (let i = 0; i < data.length; i += 4) sum += 0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2];
        return sum / (data.length / 4);
    }, png.toString('base64'));
}

test.describe('square v5, the default square', () => {
    test.describe.configure({ mode: 'serial' });

    test('a player with no flags stands in v5 off the CDN, the ground where Sudowoodo stood open', async ({ game }) => {
        const { page } = game;
        await game.skipWithoutAssets(['feature/hub-world/square-v5/square-v5.json']);
        const files = await liveFiles(page);
        const liveBytes = await (await page.request.get(files.contract)).body();
        const live = JSON.parse(liveBytes.toString('utf8').replace(/^\uFEFF/, '')) as {
            objects: { id: string; x: number; y: number; footY: number }[];
            stations: Record<string, { x: number; y: number; approach?: { x: number; y: number } }>;
        };

        // The whole contract stood up: every object but the stall Sudowoodo
        // took to the base (`SQUARE_V5_RETIRED`), the night and the plants.
        const retired = ['stall-back', 'stall-counter'];
        await expect(async () => {
            const v5 = await report(page);
            expect(v5?.layout).toBe('v5');
            expect(v5?.objects.map(object => object.id).sort())
                .toEqual(live.objects.map(object => object.id).filter(id => !retired.includes(id)).sort());
            expect(v5?.night?.lightMap.mode).toBe('map');
            expect(v5?.plants?.plants.length).toBeGreaterThan(0);
            expect(v5?.stations.find(station => station.key === 'wareshop')).toBeUndefined();
        }).toPass({ timeout: 30_000 });

        // Its sprites came from the atlas when the CDN's atlas was cut from
        // this contract (two requests, not ~270: CI run 40047409163), and
        // the plants from one bake; a stale or missing atlas, sheet by sheet.
        const index = await page.request.get(files.atlas);
        const meta = index.ok() ? ((await index.json()) as { meta?: { image?: string; contract?: string } }).meta : undefined;
        const drawn = (await report(page))!;
        if (meta?.contract === fingerprint(liveBytes)) {
            expect(drawn.atlas).toBe(`atlas/${meta.image}`);
            expect(drawn.textures.objects).toHaveLength(1);
            expect(drawn.textures.windows).toEqual(drawn.textures.objects);
            expect(drawn.textures.plants).toHaveLength(1);
        } else {
            test.info().annotations.push({ type: 'square-v5-atlas', description: 'stale or missing: re-run scripts/square_v5_atlas.py' });
            expect(drawn.atlas).toBeNull();
        }

        // Every keeper on the contract's point, but the two the layout moves
        // on purpose: both Kecleon counters one pixel right (owner playtest
        // 2026-11-20, `SQUARE_V5_STATION_NUDGES`).
        const moved: Record<string, { x: number; y: number }> = { shop: { x: 284, y: 237 }, tmshop: { x: 300, y: 237 } };
        const stations = (await hubStations(page))!;
        for (const station of stations.stations) {
            if (moved[station.key] || !live.stations[station.key]) continue;
            expect({ x: station.x, y: station.y }, station.key).toEqual({ x: live.stations[station.key].x, y: live.stations[station.key].y });
        }
        for (const [key, at] of Object.entries(moved)) expect(stations.stations.find(station => station.key === key), key).toMatchObject(at);

        // Where the stall stood: no stall and no station to open, and the
        // ground the guild's stairs took (doc 87 §3.5, G-3). Undrawn, that
        // is grass a walker stands on with the stairs' prompt, the station
        // placed from code (`square-v5-reach.spec.ts` "where the stall
        // stood…"). Drawn, it is the stairwell itself, walled; the banner
        // stands where the export put it and the prompt is at the stair head.
        const drawnStairs = v5GuildStairsDrawn(live);
        test.info().annotations.push({ type: 'square-v5-guild-stairs', description: drawnStairs ? 'drawn' : 'not drawn' });
        expect(stations.stations.map(station => station.key)).not.toContain('wareshop');
        expect(stations.stations.map(station => station.key)).toContain(GUILD_STAIRS_STATION);
        const promptReadyAt = async (x: number, y: number): Promise<void> => {
            await place(page, x, y);
            await expect.poll(async () => {
                const now = await hubStations(page);
                return now?.promptReady ? now.prompt : 'not ready';
            }, `prompt at (${x},${y})`).toBe(GUILD_STAIRS_STATION);
        };
        if (drawnStairs) {
            expect((await report(page))?.objects.map(object => object.id)).toContain(SQUARE_V5_GUILD_BANNER.id);
            await promptReadyAt(SQUARE_V5_GUILD_STAIRS.x, SQUARE_V5_GUILD_STAIRS.y);
        } else {
            const where = live.stations['wareshop'];
            if (where?.approach) await promptReadyAt(where.approach.x, where.approach.y);
        }

        // The east road (owner playtest 2026-11-22): in front of the board
        // the prompt names the board; a step short of the gate's posts it
        // names nothing; at the gate's mouth it names Set Out Exploring (the
        // gate's touch strip as a way out, `square-gate-sign.ts`), never the
        // board. Each spot is west of the strip, so none opens the gate.
        // `square-prompt-zones.spec.ts` holds every row of the road.
        // Polled on the prompt itself: it is resolved on the frame after the warp.
        const promptAt = async (x: number, y: number, expected: string | null): Promise<void> => {
            await place(page, x, y);
            await expect.poll(async () => (await hubStations(page))?.prompt ?? null, `prompt at (${x},${y})`).toBe(expected);
        };
        const board = live.stations['board'];
        await promptAt(board.x, board.y, 'board');
        await promptAt(896, board.y, null);
        await promptAt(906, board.y, 'exit:gate');

        // Drawn: down the stairs, by real input. The stairs are lit once Team
        // Alakazam's scene has opened the guild's books (doc 87 §3.3; dark,
        // walking into them only says so), and the square reads that at
        // entry, so the beat is arranged and the square entered again. Then
        // up from the stair head onto the bottom step goes down to the hall
        // (`GUILD_STAIRS_DOWN`). The page is left there for the next reset.
        if (drawnStairs) {
            await page.evaluate(async beat => {
                const api = (window as any).__pmdTestApi;
                await api.arrange(async () => {
                    await api.markStoryBeat('act1.lugia');
                    await api.markStoryBeat(beat);
                });
            }, GUILD_STAIRS_BEAT);
            expect(await page.evaluate(() => (window as any).__pmdTestApi.reenterScene())).toBe(true);
            await waitForPlayerControl(page, 30_000);
            await promptReadyAt(SQUARE_V5_GUILD_STAIRS.x, SQUARE_V5_GUILD_STAIRS.y);
            await walkIntoExit(page, 'ArrowUp', 'GuildHallScene');
            expect(await page.evaluate(() => (window as any).__pmdTestApi.currentScene())).toBe('GuildHallScene');
        }
    });
});

test.describe('square v5: depth and the night, on the fixture', () => {
    test.use({ contextOptions: { reducedMotion: 'no-preference' } });

    test('Kangaskhan in front of its storage, a lamp lighting the leader, the windows on', async ({ game }) => {
        const { page } = game;
        await game.skipWithoutAssets();
        await serveFixture(page);
        try {
            await page.evaluate(base => (window as any).__pmdTestApi.useSquare('v5', base), ART);
            expect(await page.evaluate(() => (window as any).__pmdTestApi.reenterScene())).toBe(true);
            await expect(async () => {
                const v5 = await report(page);
                expect(v5?.layout).toBe('v5');
                // The fixture's stall is read out as the live contract's is (`SQUARE_V5_RETIRED`).
                expect(v5?.objects.map(object => object.id)).toEqual(['storage-body', 'storage-counter']);
                expect(v5?.night?.lightMap.mode).toBe('map');
                expect(v5?.plants?.plants).toHaveLength(4);
                expect(v5?.stations.find(station => station.key === 'storage')?.depth).not.toBeNull();
                const v4 = await page.evaluate(() => (window as any).__pmdTestApi.squareV4());
                expect(v4?.sleeper).toMatchObject({ species: 'Snorlax', asleep: true, letters: 3 });
            }).toPass({ timeout: 30_000 });

            // Depth: Kangaskhan at the storage mouth draws over the storage
            // building, and its own counter (the art's call) over Kangaskhan.
            const v5 = (await report(page))!;
            const storage = v5.objects.find(object => object.id === 'storage-body')!;
            const counter = v5.objects.find(object => object.id === 'storage-counter')!;
            const kangaskhan = v5.stations.find(station => station.key === 'storage')!;
            expect(kangaskhan.depth!).toBeGreaterThan(storage.depth);
            expect(counter.depth).toBeGreaterThan(kangaskhan.depth!);

            // Night: the map is drawn, every lamp and the window on.
            await page.evaluate(() => (window as any).__pmdLighting.setHour(22));
            await expect.poll(async () => {
                const night = (await report(page))?.night;
                return Boolean(night?.lightMap.visible && night.lamps.every(lamp => lamp.level > 0)
                    && night.windows.every(window => window.lit && window.alpha > 0));
            }).toBe(true);

            // The leader under the plaza lamp is lit; out on the lawn, not.
            await place(page, 760, 620);
            await expect.poll(async () => (await report(page))?.leader?.y).toBe(620);
            const dark = (await report(page))!.leader!.light!;
            const darkPixels = await middleLuma(page);
            await place(page, 569, 290);
            await expect.poll(async () => (await report(page))?.leader?.y).toBe(290);
            const lit = (await report(page))!.leader!.light!;
            const luma = (c: { r: number; g: number; b: number }) => 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b;
            expect(luma(lit)).toBeGreaterThan(luma(dark) * 1.3);
            // …and on the canvas itself: the pixels round the leader are brighter.
            await expect.poll(() => middleLuma(page)).toBeGreaterThan(darkPixels * 1.2);

            // Noon: the map hides (a white multiply is the art itself).
            await page.evaluate(() => (window as any).__pmdLighting.setHour(10));
            await expect.poll(async () => (await report(page))?.night?.lightMap.visible).toBe(false);
        } finally {
            await page.evaluate(() => {
                (window as any).__pmdLighting?.clear();
                (window as any).__pmdTestApi.useSquare(null);
            });
            await page.evaluate(() => (window as any).__pmdTestApi.reenterScene());
            await page.unroute(`${ART}/**`);
        }
    });
});
