import { readFileSync } from 'node:fs';
import path from 'node:path';
import type { Page } from '@playwright/test';
import { HUB_ENTRY_BEATS } from '../helpers/boot';
import { test, expect } from '../helpers/fixtures';
import { leanInto } from '../helpers/walk';
import { closeDialog } from '../helpers/close-dialog';

/**
 * Square v5, every player's square (owner 2026-10-23), as a player meets it.
 *
 * The first test is the default itself: a save with no flags, no `?dev` and
 * no pin stands in v5 read off the CDN (the live contract), with Sudowoodo
 * behind his moved stall and the prompt naming him from its approach. The
 * square-entry smoke (`plot-round-trip`) asserts the same default on the
 * deploy tier.
 *
 * The second is the night and the depth, on a committed fixture
 * (`e2e/fixtures/square-v5/`, cut from the live contract: its real stations
 * and exits, the storage building and counter with their windows, the
 * stall's back and counter, three blooms and a bush, on a flat lawn with one
 * plaza lamp), served by `page.route` from a host that does not exist,
 * through the `?square-v5-base` folder rule, so the pixels it measures do
 * not move with the art: Kangaskhan standing in FRONT of the storage it
 * keeps, the night as a light map that lights the leader under a lamp, the
 * windows coming on, the sleeper, the shipped square's whole cast
 * standing in it, the shiny Psyduck included, and a walk right from the
 * west exit across the west bridge's deck. The keepers, townsfolk and
 * sleeper are CDN sprites, so both need the assets like every square spec.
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

interface TownsfolkReport {
    layout: string;
    expected: string[];
    standing: { id: string; shiny: boolean }[];
}

// NOTE: page.evaluate callbacks serialize into the browser — reference the
// hooks via window inside each callback.
const report = (page: Page): Promise<V5Report | null> => page.evaluate(() => (window as any).__pmdTestApi.squareV5());
const townsfolk = (page: Page): Promise<TownsfolkReport | null> =>
    page.evaluate(() => (window as any).__pmdTestApi.squareTownsfolk());
const hubStations = (page: Page): Promise<HubStations | null> => page.evaluate(() => (window as any).__pmdTestApi.hubStations());

/** The live contract every player's square is built from. */
const LIVE_CONTRACT = 'https://assets.tahatime.com/feature/hub-world/square-v5/square-v5.json';
/** Its sprite atlas's index (`scripts/square_v5_atlas.py`). */
const LIVE_ATLAS = 'https://assets.tahatime.com/feature/hub-world/square-v5/atlas/square-v5-atlas.json';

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

    test('a player with no flags stands in v5 off the CDN, Sudowoodo behind his moved stall', async ({ game }) => {
        const { page } = game;
        await game.skipWithoutAssets(['feature/hub-world/square-v5/square-v5.json']);
        const liveBytes = await (await page.request.get(LIVE_CONTRACT)).body();
        const live = JSON.parse(liveBytes.toString('utf8').replace(/^\uFEFF/, '')) as {
            objects: { id: string }[];
            stations: Record<string, { x: number; y: number; approach?: { x: number; y: number } }>;
        };

        // The whole contract stood up: every object, the night and the plants.
        await expect(async () => {
            const v5 = await report(page);
            expect(v5?.layout).toBe('v5');
            expect(v5?.objects.map(object => object.id).sort()).toEqual(live.objects.map(object => object.id).sort());
            expect(v5?.night?.lightMap.mode).toBe('map');
            expect(v5?.plants?.plants.length).toBeGreaterThan(0);
            expect(v5?.stations.find(station => station.key === 'wareshop')?.depth).not.toBeNull();
        }).toPass({ timeout: 30_000 });

        // Its sprites came from the atlas when the CDN's atlas was cut from
        // this contract (two requests, not ~270: CI run 40047409163), and
        // the plants from one bake; a stale or missing atlas, sheet by sheet.
        const index = await page.request.get(LIVE_ATLAS);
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

        // Every keeper on the contract's point: the wareshop's is the moved one.
        const stations = (await hubStations(page))!;
        for (const station of stations.stations) {
            if (live.stations[station.key]) expect({ x: station.x, y: station.y }, station.key).toEqual({ x: live.stations[station.key].x, y: live.stations[station.key].y });
        }
        expect(stations.stations.find(station => station.key === 'wareshop')).toMatchObject({ x: 856, y: 454 });

        // Depth: Sudowoodo draws over the stall's awning and posts, and the
        // counter (with its wares) over him.
        const v5 = (await report(page))!;
        const back = v5.objects.find(object => object.id === 'stall-back')!;
        const counter = v5.objects.find(object => object.id === 'stall-counter')!;
        const sudowoodo = v5.stations.find(station => station.key === 'wareshop')!;
        expect(sudowoodo.depth!).toBeGreaterThan(back.depth);
        expect(counter.depth).toBeGreaterThan(sudowoodo.depth!);

        // Walked up to from the stall's approach, the prompt names him, and
        // the station opens his shop.
        const approach = live.stations['wareshop'].approach!;
        await place(page, approach.x, approach.y);
        await expect.poll(async () => {
            const now = await hubStations(page);
            return now?.promptReady ? now.prompt : null;
        }).toBe('wareshop');
        expect(await page.evaluate(() => (window as any).__pmdTestApi.openDistrictStation('wareshop'))).toBe(true);
        const wares = page.getByRole('dialog', { name: 'Sudowoodo Wares' });
        await expect(wares).toBeVisible();
        await closeDialog(wares);
        await expect(wares).toHaveCount(0);
    });
});

test.describe('square v5: depth and the night, on the fixture', () => {
    // The shiny Psyduck joins the square once act 1 is complete; the square
    // reads the beats at create time, hence the rebuild.
    test.use({
        contextOptions: { reducedMotion: 'no-preference' },
        resetOptions: { beats: [...HUB_ENTRY_BEATS, 'act1.complete'], rebuild: true },
    });

    test('Kangaskhan in front of its storage, a lamp lighting the leader, the windows on, the whole cast, the west bridge', async ({ game }) => {
        const { page } = game;
        await game.skipWithoutAssets();
        await serveFixture(page);
        try {
            // The shipped square's cast first (the fallback v5 replaces): who
            // the story stands up today.
            await page.evaluate(() => (window as any).__pmdTestApi.useSquare('shipped'));
            expect(await page.evaluate(() => (window as any).__pmdTestApi.reenterScene())).toBe(true);
            await expect(async () => {
                const shipped = await townsfolk(page);
                expect(shipped?.layout).toBe('shipped');
                expect(shipped?.standing.length).toBe(shipped?.expected.length);
            }).toPass({ timeout: 30_000 });
            const shippedCast = (await townsfolk(page))!.expected;
            expect(shippedCast).toContain('cultivator-student-shiny');

            await page.evaluate(base => (window as any).__pmdTestApi.useSquare('v5', base), ART);
            expect(await page.evaluate(() => (window as any).__pmdTestApi.reenterScene())).toBe(true);
            await expect(async () => {
                const v5 = await report(page);
                expect(v5?.layout).toBe('v5');
                expect(v5?.objects.map(object => object.id)).toEqual(['storage-body', 'storage-counter', 'stall-back', 'stall-counter']);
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

            // The same cast as the shipped square, the shiny Psyduck in its coat.
            await expect(async () => {
                const cast = await townsfolk(page);
                expect(cast?.layout).toBe('v5');
                expect(cast?.expected).toEqual(shippedCast);
                expect(cast?.standing.map(row => row.id)).toEqual(shippedCast);
                expect(cast?.standing.find(row => row.id === 'cultivator-student-shiny')?.shiny).toBe(true);
            }).toPass({ timeout: 30_000 });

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

            // The west bridge (owner 2026-10-24: coming from base camp and
            // walking right, its collider stopped him short of the planks).
            // From where the west exit lands a walker (`v4ReturnSpawn`:
            // (36,314), facing right), holding right and nothing else
            // crosses the deck on Arcade's own bodies: the walker comes to
            // rest only well past the river (x 120..175), on the row it
            // started on. `square-v5-reach.spec.ts` walks every row.
            await place(page, 36, 314);
            await expect.poll(async () => (await report(page))?.leader?.y).toBe(314);
            const crossed = await leanInto(page, 'ArrowRight', 'west bridge, right only');
            expect(crossed.x).toBeGreaterThan(200);
            expect(crossed.y).toBe(314);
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
