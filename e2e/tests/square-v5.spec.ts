import { readFileSync } from 'node:fs';
import path from 'node:path';
import type { Page } from '@playwright/test';
import { HUB_ENTRY_BEATS } from '../helpers/boot';
import { test, expect } from '../helpers/fixtures';

/**
 * Square v5 behind the Developer preview (owner 2026-10-23), as a player
 * meets it: Kangaskhan standing in FRONT of the storage it keeps (v4 drew it
 * behind the building's flat above layer), the night as a light map that
 * lights the leader under a lamp, the windows coming on, the sleeper, and the
 * shipped square's whole cast standing in it, the shiny Psyduck included.
 *
 * The art is a committed fixture (`e2e/fixtures/square-v5/`, cut from the
 * square-v5 export of 2026-10-23: its real stations and exits, the storage
 * building and counter with their windows, three blooms and a bush, on a
 * flat lawn with one plaza lamp), served by
 * `page.route` from a host that does not exist, through the
 * `?square-v5-base` folder rule. The keepers, townsfolk and sleeper are CDN
 * sprites, so this needs the assets like every square spec.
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
    stations: { key: string; depth: number | null }[];
    leader: { x: number; y: number; light: { r: number; g: number; b: number } | null } | null;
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

test.describe('square v5 (developer preview)', () => {
    // The shiny Psyduck joins the square once act 1 is complete; the square
    // reads the beats at create time, hence the rebuild.
    test.use({
        contextOptions: { reducedMotion: 'no-preference' },
        resetOptions: { beats: [...HUB_ENTRY_BEATS, 'act1.complete'], rebuild: true },
    });

    test('Kangaskhan in front of its storage, a lamp lighting the leader, the windows on, the whole cast', async ({ game }) => {
        const { page } = game;
        await game.skipWithoutAssets();
        await serveFixture(page);
        try {
            // The shipped square's cast first: who the story stands up today.
            await expect(async () => {
                const shipped = await townsfolk(page);
                expect(shipped?.layout).toBe('shipped');
                expect(shipped?.standing.length).toBe(shipped?.expected.length);
            }).toPass({ timeout: 30_000 });
            const shippedCast = (await townsfolk(page))!.expected;
            expect(shippedCast).toContain('cultivator-student-shiny');

            await page.evaluate(base => (window as any).__pmdTestApi.useSquarePreview('v5', base), ART);
            expect(await page.evaluate(() => (window as any).__pmdTestApi.reenterScene())).toBe(true);
            await expect(async () => {
                const v5 = await report(page);
                expect(v5?.layout).toBe('v5');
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
        } finally {
            await page.evaluate(() => {
                (window as any).__pmdLighting?.clear();
                (window as any).__pmdTestApi.useSquarePreview('off');
            });
            await page.evaluate(() => (window as any).__pmdTestApi.reenterScene());
            await page.unroute(`${ART}/**`);
        }
    });
});
