import type { Page } from '@playwright/test';
import { VisitHomeResponseSchema } from '@singularity/pmd-contracts';
import { test, expect } from '../helpers/fixtures';
import { plainStoryText } from '../helpers/tutorial-story';
import { enterPlot, openApp } from '../helpers/boot';
import { waitForPlayerControl } from '../helpers/walk';
import EN from '../../public/i18n/en.json';

interface Point { x: number; y: number }
interface Base {
    terrain: string; house: string | null; houseDrawn: boolean;
    spawn: Point; anchors: Record<string, Point>; door: Point | null;
    yard: { w: number; h: number; placed: number };
}
interface Sprite extends Point {
    texture: string; frame: string; w: number; h: number;
    scaleX: number; scaleY: number; visible: boolean; alpha: number;
}
interface Api {
    setHomeTier(tier: number): Promise<void>;
    pickTerrain(id: string): Promise<void>;
    markStoryBeat(beat: string): Promise<void>;
    openPlot(): Promise<void>;
    arrange(work: () => Promise<void>): Promise<void>;
    openPlotHouse(): Promise<boolean>;
    currentScene(): string;
    plotBase(): Base;
    sceneSprites(key: string): Sprite[];
    getProfile(): Promise<unknown>;
    visitHome(key: string): Promise<{ status: string; source: string; plotKey: string }>;
    leaveHomeVisit(): Promise<boolean>;
    homeInteract(): { inside: boolean; roomId: string; swallowed: boolean };
    homeEditor: { open(): Promise<boolean>; state(): { open: boolean; announcement: string | null } };
}
// page.evaluate callbacks cannot close over Node functions.
const readBase = (page: Page) => page.evaluate(() =>
    (window as unknown as { __pmdTestApi: Api }).__pmdTestApi.plotBase());

async function readyBase(page: Page, terrain: string, w: number, h: number): Promise<Base> {
    await expect.poll(() => readBase(page)).toMatchObject({ terrain, houseDrawn: true, yard: { w, h } });
    return readBase(page);
}
async function nativePainting(page: Page, terrain: string, w: number, h: number): Promise<void> {
    await expect.poll(() => page.evaluate(key =>
        (window as unknown as { __pmdTestApi: Api }).__pmdTestApi.sceneSprites(key), `plot-${terrain}-below`))
        .toContainEqual(expect.objectContaining({ texture: `plot-${terrain}-below`, w, h,
            scaleX: 1, scaleY: 1, visible: true, alpha: 1 }));
}

/** Actual saved home, read from Playwright's real IndexedDB snapshot; never seeded. */
function savedHomes(value: unknown): Record<string, unknown>[] {
    if (value === null || typeof value !== 'object') return [];
    const object = value as Record<string, unknown>;
    if (object['terrain'] === 'spring' && Array.isArray(object['rooms']) && object['tier'] === 1) {
        // RxDB revision metadata is storage machinery, not the owned home.
        return [Object.fromEntries(Object.entries(object).filter(([key]) => !key.startsWith('_')))];
    }
    return Object.values(object).flatMap(savedHomes);
}

/**
 * A host whose layout still says a home zone (owner 2026-11-05: a base
 * stands only on the seven camps, and a save picked before that may still
 * name Beau Plains) is visited on the camp nearest it, the forest, and never
 * on the zone or on nothing. The rest is the account-home visit as it was:
 * the host's tier, house and room, the editor refused, and the owner's own
 * camp and save untouched on the way back.
 */
test('an anonymous account-home visit to a host still on a home zone stands on the nearest camp and preserves the owner home', async ({ game }) => {
    const { page } = game;
    await game.skipWithoutAssets(['feature/district/forest.png', 'feature/district/spring.png', 'objects/House_Normal.None.png', 'objects/Crate_Wood_Front.None.png']);
    // These are transparent rendering preconditions, not an earned plot grant.
    await page.evaluate(async () => {
        const live = (window as unknown as { __pmdTestApi: Api }).__pmdTestApi;
        // The writes with Phaser's loop asleep (`arrange`); the walk to the plot after.
        await live.arrange(async () => {
            await live.setHomeTier(1); await live.pickTerrain('spring');
            await live.markStoryBeat('square.plot'); await live.markStoryBeat('home.arrival');
        });
        await live.openPlot();
    });
    await page.waitForFunction(() => (window as unknown as { __pmdTestApi: Api }).__pmdTestApi.currentScene() === 'PlotScene');
    await waitForPlayerControl(page);
    const own = await readyBase(page, 'spring', 7, 7);
    await nativePainting(page, 'spring', 600, 600);
    const profileBefore = await page.evaluate(() => (window as unknown as { __pmdTestApi: Api }).__pmdTestApi.getProfile());
    const homeBefore = savedHomes(await page.context().storageState({ indexedDB: true }));
    expect(homeBefore).toHaveLength(1);

    const response = VisitHomeResponseSchema.parse({
        owner: { userId: 42, teamName: 'Team Bidoof', alias: 'Brave Bidoof #42',
            aliasAvatar: 'Bidoof', leaderSpecies: 'Bidoof', rankTier: 1 },
        layout: { tier: 2, terrain: 'beau-plains', house: 'house', visibility: 'public',
            rooms: [{ id: 'main', w: 12, h: 8, placed: [{ furnitureId: 'crate', instanceId: 'visitor-crate-1',
                x: 1, y: 1, rot: 0, layer: 'object' }] }, { id: 'yard', w: 7, h: 7, placed: [] }],
            residents: [{ species: 'Bidoof', shiny: false }], teamName: 'Team Bidoof',
            leaderSpecies: 'Bidoof', badge: '', rankTier: 1, updatedAt: '2026-10-14T00:00:00Z' },
        updatedAt: '2026-10-14T00:00:00Z',
    });
    const requests: { method: string; authorization: string | undefined }[] = [];
    // All API traffic stays local. No real account, publishing or server readiness is claimed.
    await page.route('**/api/**', route => route.fulfill({ status: 503, contentType: 'application/json', body: '{}' }));
    await page.route('**/api/pmd/homes/42', async route => {
        requests.push({ method: route.request().method(), authorization: route.request().headers()['authorization'] });
        await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(response) });
    });
    try {
        const visiting = page.evaluate(() => (window as unknown as { __pmdTestApi: Api }).__pmdTestApi.visitHome('async:42'));
        const story = page.locator('app-story-text-dialog');
        await expect(story.locator('.story-line:not(.story-line-sizer)')).toHaveText(plainStoryText(EN.story.home.visit.arrived.copy));
        const advance = story.getByRole('button', { name: EN.story.box.advance, exact: true });
        await expect(advance).toHaveClass(/\bready\b/); await advance.press('Enter');
        await expect(story).toBeHidden();
        expect(await visiting).toMatchObject({ status: 'ready', source: 'server', plotKey: 'async:42' });
        await waitForPlayerControl(page);
        // The layout said Beau Plains; plains are nearest the forest camp.
        const guest = await readyBase(page, 'forest', 7, 7);
        await nativePainting(page, 'forest', 504, 552);
        expect(await page.evaluate(key =>
            (window as unknown as { __pmdTestApi: Api }).__pmdTestApi.sceneSprites(key), 'plot-beau-plains-below')).toEqual([]);
        expect(guest.house).toBe('house'); expect(guest.door).toEqual(guest.anchors['door']);
        expect(guest.spawn).not.toEqual(own.spawn);
        expect(requests).toEqual([{ method: 'GET', authorization: undefined }]);
        await test.info().attach('Account-home exterior on the nearest camp', { body: await page.screenshot(), contentType: 'image/png' });

        // The real editor refuses before loading or changing any home state.
        const refusal = await page.evaluate(async () => {
            const live = (window as unknown as { __pmdTestApi: Api }).__pmdTestApi;
            return { opened: await live.homeEditor.open(), state: live.homeEditor.state() };
        });
        expect(refusal.opened).toBe(false);
        expect(refusal.state).toMatchObject({ open: false, announcement: 'story.home.visit.read-only' });
        await expect(page.locator('app-home-editor-dialog')).toHaveCount(0);

        // The outgoing Plot returns false during its real scene handoff.
        // Act once, then require the incoming room's actual staged state.
        await page.evaluate(() => (window as unknown as { __pmdTestApi: Api }).__pmdTestApi.openPlotHouse());
        await page.waitForFunction(() => (window as unknown as { __pmdTestApi: Api }).__pmdTestApi.currentScene() === 'HomeRoomScene');
        await page.waitForFunction(() => (window as unknown as { __pmdTestApi: Api }).__pmdTestApi.homeInteract()?.inside);
        await waitForPlayerControl(page);
        await expect.poll(() => page.evaluate(() => {
            const sprites = (window as unknown as { __pmdTestApi: Api }).__pmdTestApi.sceneSprites('');
            const floor = sprites.filter(s => s.texture === 'sheet:objects:Floor_Home_House.None' ||
                (s.texture === 'dungeon:atlas:TemporalTower' && s.frame.includes('_floor_')));
            return { count: floor.length, columns: new Set(floor.map(s => s.x)).size,
                floorRows: new Set(floor.map(s => s.y)).size, cells: floor.every(s => s.w === 16 && s.h === 16) };
        })).toEqual({ count: 84, columns: 12, floorRows: 7, cells: true });
        // Actual builder draws floors on rows 1..h-1 and the wall on row 0: 12×8 room.
        await expect.poll(() => page.evaluate(() =>
            (window as unknown as { __pmdTestApi: Api }).__pmdTestApi.sceneSprites('furniture-crate')))
            .toContainEqual(expect.objectContaining({ texture: 'furniture-crate', w: 16, h: 16, visible: true }));
        await test.info().attach('Native account-home room', { body: await page.screenshot(), contentType: 'image/png' });

        expect(await page.evaluate(() => (window as unknown as { __pmdTestApi: Api }).__pmdTestApi.leaveHomeVisit())).toBe(true);
        await page.waitForFunction(() => (window as unknown as { __pmdTestApi: Api }).__pmdTestApi.currentScene() === 'PlotScene');
        await waitForPlayerControl(page);
        expect(await readyBase(page, 'spring', 7, 7)).toMatchObject({ house: own.house, door: own.door });
        await nativePainting(page, 'spring', 600, 600);
        expect(await page.evaluate(() => (window as unknown as { __pmdTestApi: Api }).__pmdTestApi.getProfile())).toEqual(profileBefore);
        expect(savedHomes(await page.context().storageState({ indexedDB: true }))).toEqual(homeBefore);
        await test.info().attach('Native account-home render facts', { contentType: 'application/json',
            body: JSON.stringify({ own, guest, owner: response.owner, rooms: response.layout.rooms, requests }) });
        await openApp(page); await page.getByRole('option', { name: /^play$/i }).press('Enter');
        // Since #1228 a welcomed owner's Play stands in the square's plaza
        // (`HomeArrivalService.coldStartAtHome`); the owned plot is one road west.
        await page.waitForFunction(() => (window as unknown as { __pmdTestApi: Api }).__pmdTestApi.currentScene() === 'HubWorldScene');
        await waitForPlayerControl(page);
        await enterPlot(page);
        await waitForPlayerControl(page);
        await readyBase(page, 'spring', 7, 7); await nativePainting(page, 'spring', 600, 600);
    } finally {
        await page.unroute('**/api/pmd/homes/42'); await page.unroute('**/api/**');
    }
});
