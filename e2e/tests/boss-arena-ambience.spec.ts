import { test, expect } from '../helpers/fixtures';
import type { Page } from '@playwright/test';
import { enterBossFloor } from '../helpers/boot';

interface ArenaObject {
    name: string; x: number; y: number; scaleX: number; scaleY: number; depth: number; visible: boolean;
    crop: { x: number; y: number; width: number; height: number } | null;
}
interface ArenaObservation {
    state: string; slug: string | null;
    presentation: { scale: number; origin: { x: number; y: number }; crop: { x: number; y: number; width: number; height: number } | null; depth: number } | null;
    objects: ArenaObject[]; actors: ArenaObject[];
    ambience: { state: string; particleCount: number; issues: string[] } | null;
}
interface ArenaApi {
    bossArenaAmbience(): ArenaObservation | null;
    dungeonState(): { phase: string; bossCount: number };
    leaveDungeon(): boolean;
    currentScene(): string | null;
}

const arenas = [
    { dungeon: 'mt-thunder', slug: 'mt-thunder', crop: { x: 60, y: 44, width: 312, height: 264 } },
    { dungeon: 'mt-blaze', slug: 'mt-blaze', crop: { x: 112, y: 108, width: 312, height: 264 } },
    { dungeon: 'mt-faraway', slug: 'mt-faraway', crop: { x: 96, y: 92, width: 312, height: 264 } },
    { dungeon: 'northern-range', slug: 'northern-range', crop: { x: 60, y: 8, width: 312, height: 264 } },
    { dungeon: 'stormy-sea', slug: 'stormy-sea', crop: { x: 84, y: 64, width: 312, height: 264 } },
    { dungeon: 'magma-cavern', slug: 'magma-cavern', crop: { x: 60, y: 44, width: 312, height: 264 } },
    { dungeon: 'sky-tower', slug: 'sky-tower', crop: { x: 108, y: 116, width: 312, height: 264 } },
    { dungeon: 'mt-steel', slug: 'mt-steel', crop: { x: 64, y: 36, width: 312, height: 264 } },
] as const;

test.describe.configure({ mode: 'serial' });

async function observation(page: Page): Promise<ArenaObservation | null> {
    return page.evaluate(() => (window as unknown as { __pmdTestApi: ArenaApi }).__pmdTestApi.bossArenaAmbience());
}

/** Advance authored text and choices with their real controls until the boss room is playable. */
async function advanceBossIntro(page: Page): Promise<void> {
    const dialog = page.locator('app-story-text-dialog');
    const advance = dialog.getByRole('button', { name: 'Continue', exact: true });
    for (let lines = 0; lines < 48 && await dialog.isVisible(); lines++) {
        const choices = dialog.locator('.choice-option');
        await expect.poll(async () => await choices.first().isVisible() || await advance.evaluateAll(buttons =>
            buttons.some(button => button.classList.contains('ready')),
        )).toBeTruthy();
        if (await choices.first().isVisible()) await choices.first().click();
        else await advance.click();
    }
    await expect(dialog).toBeHidden();
}

for (const arena of arenas) {
    test(`${arena.slug}: renders its native painting through the genuine boss route`, async ({ game }, testInfo) => {
        await game.skipWithoutAssets();
        const page = game.page;
        await enterBossFloor(page, arena.dungeon, 3216);
        await advanceBossIntro(page);
        await expect.poll(async () => (await observation(page))?.ambience?.state).toBe('ready');
        const rendered = await observation(page);
        expect(rendered?.slug).toBe(arena.slug);
        expect(rendered?.presentation).toMatchObject({ scale: 1, origin: { x: 96, y: 72 }, crop: arena.crop, depth: -0.5 });
        expect(rendered?.objects[0]).toMatchObject({ depth: -1, visible: true, crop: arena.crop });
        expect(rendered?.actors).toHaveLength(1);
        const leader = rendered!.actors[0];
        expect([leader.x, leader.y, leader.scaleX, leader.scaleY, leader.depth].every(Number.isFinite)).toBe(true);
        expect(leader.x).toBeGreaterThanOrEqual(96);
        expect(leader.x).toBeLessThan(408);
        expect(leader.y).toBeGreaterThanOrEqual(72);
        expect(leader.y).toBeLessThan(336);
        expect(leader.scaleX).toBeGreaterThan(0);
        expect(leader.scaleY).toBeGreaterThan(0);
        expect(leader.depth).toBeGreaterThan(-1);
        if (arena.slug === 'mt-thunder') {
            const oldObservation = rendered!;
            const exited = await page.evaluate(() => (window as unknown as { __pmdTestApi: ArenaApi }).__pmdTestApi.leaveDungeon());
            expect(exited).toBe(true);
            await expect.poll(() => page.evaluate(() =>
                (window as unknown as { __pmdTestApi: ArenaApi }).__pmdTestApi.currentScene(),
            )).toBe('HubWorldScene');
            await enterBossFloor(page, arena.dungeon, 3216);
            await advanceBossIntro(page);
            await expect.poll(async () => (await observation(page))?.ambience?.state).toBe('ready');
            const reentered = await observation(page);
            expect(reentered).toMatchObject({ slug: arena.slug, presentation: oldObservation.presentation });
            expect(reentered?.objects[0]).toMatchObject({ depth: -1, visible: true, crop: arena.crop });
        }
        await testInfo.attach(`${arena.slug}-boss-room`, { body: await page.screenshot(), contentType: 'image/png' });
    });
}

for (const { dungeon, effect } of [
    { dungeon: 'mt-blaze', effect: 'Heat_Wave.1' },
    { dungeon: 'mt-thunder', effect: 'Clouds_Overhead.1' },
    { dungeon: 'stormy-sea', effect: '__zone-biome-' },
] as const) {
    test(`${dungeon}: authored ambience is visible, moves and obeys live reduced-motion changes`, async ({ game }) => {
        await game.skipWithoutAssets();
        const page = game.page;
        await enterBossFloor(page, dungeon, 3217);
        await advanceBossIntro(page);
        await expect.poll(async () => (await observation(page))?.ambience?.state).toBe('ready');
        const initial = (await observation(page))!;
        const effectObject = initial.objects.find(item => item.name.includes(effect));
        expect(effectObject, `${effect} object is part of the live rendered scene`).toBeDefined();
        expect(effectObject).toMatchObject({ visible: true });
        expect(effectObject!.depth).toBeGreaterThan(-1);
        const start = { x: effectObject!.x, y: effectObject!.y };
        await expect.poll(async () => {
            const current = (await observation(page))?.objects.find(item => item.name.includes(effect));
            return current && (current.x !== start.x || current.y !== start.y);
        }).toBe(true);

        await page.emulateMedia({ reducedMotion: 'reduce' });
        const frozen = (await observation(page))!.objects.find(item => item.name.includes(effect))!;
        const frozenAt = { x: frozen.x, y: frozen.y };
        await expect.poll(async () => {
            const current = (await observation(page))?.objects.find(item => item.name.includes(effect));
            return current ? { x: current.x, y: current.y } : null;
        }).toEqual(frozenAt);
        await page.emulateMedia({ reducedMotion: 'no-preference' });
        await expect.poll(async () => {
            const current = (await observation(page))?.objects.find(item => item.name.includes(effect));
            return current && (current.x !== frozenAt.x || current.y !== frozenAt.y);
        }).toBe(true);
    });
}

test('missing native boss art leaves the real boss floor playable with its tile fallback', async ({ game }) => {
    await game.skipWithoutAssets();
    const page = game.page;
    await page.route('**/feature/zone/mt-blaze.png', route => route.abort());
    await enterBossFloor(page, 'mt-blaze', 3218);
    await expect.poll(() => page.evaluate(() =>
        (window as unknown as { __pmdTestApi: ArenaApi }).__pmdTestApi.dungeonState().phase,
    )).toBe('player');
    const rendered = await observation(page);
    expect(rendered).toMatchObject({ state: 'failed', slug: 'mt-blaze', presentation: null });
    expect(rendered?.objects).toEqual([]);
    expect(rendered?.actors).toHaveLength(1);
    await expect(page.locator('app-story-text-dialog')).toBeVisible();
});
