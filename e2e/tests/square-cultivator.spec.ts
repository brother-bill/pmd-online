import type { Page } from '@playwright/test';
import { test, expect } from '../helpers/fixtures';
import { HUB_ENTRY_BEATS } from '../helpers/boot';
import { waitForPlayerControl } from '../helpers/walk';
import EN from '../../public/i18n/en.json';

const COPY = EN.story.square.townsfolk;
const NORMAL = '0000';
const SHINY = '0000/0001';
// Authored along the west road's south hedge (owner 2026-10-21,
// `square-pois.ts`); square v5, every player's square since 2026-10-23,
// stands each one on the nearest free ground of its own (`square-roster.ts`),
// so WHERE is read off the live square (`squareTownsfolk`) and this holds
// who, which way and which coat.
const TEACHER = { id: 'cultivator', facing: 'up', variant: NORMAL };
const STUDENTS = [
    { id: 'cultivator-student-a', facing: 'right', variant: NORMAL },
    { id: 'cultivator-student-b', facing: 'left', variant: NORMAL },
    { id: 'cultivator-student-shiny', facing: 'right', variant: SHINY },
];
interface Sprite {
    texture: string;
    x: number;
    y: number;
    visible: boolean;
    alpha: number;
    w: number;
    h: number;
    animKey: string;
    animPlaying: boolean;
    animFrames: number;
    camScroll: { x: number; y: number; zoom: number } | null;
}
interface CultivatorApi {
    sceneSprites(substr: string): Sprite[];
    cameraBounds(): { viewWidth: number; viewHeight: number; zoom: number } | null;
    phaserLoop(): { frame: number } | null;
    openDistrictStation(key: string): Promise<boolean>;
    cameraFly(options: {
        fromX: number; fromY: number; toX: number; toY: number;
        ms: number; refollow: boolean;
    }): Promise<boolean>;
}
/** Where the square stood each townsfolk this visit, by id. */
async function standing(page: Page): Promise<Map<string, { x: number; y: number }>> {
    const report = await page.evaluate(() => (window as any).__pmdTestApi.squareTownsfolk()) as
        { standing: { id: string; x: number; y: number }[] } | null;
    return new Map((report?.standing ?? []).map(row => [row.id, { x: row.x, y: row.y }]));
}

function sprites(page: Page): Promise<Sprite[]> {
    return page.evaluate(() => (window as unknown as {
        __pmdTestApi: CultivatorApi;
    }).__pmdTestApi.sceneSprites('Idle_Anim_0054_'));
}

async function converse(page: Page, id: string, pool: readonly string[]): Promise<void> {
    // Invoke the actual interaction once. Polling this mutating route would
    // reopen the dialogue and conceal a failed interaction or a wrong pool.
    const speaking = page.evaluate(key => (window as unknown as {
        __pmdTestApi: CultivatorApi;
    }).__pmdTestApi.openDistrictStation(`npc:HubWorldScene:${key}`), id);
    const dialog = page.locator('app-story-text-dialog');
    await expect(dialog).toBeVisible();
    const line = dialog.locator('.story-line:not(.story-line-sizer)');
    const next = dialog.getByRole('button', { name: EN.story.box.advance, exact: true });
    await expect(next).toHaveClass(/\bready\b/);
    expect(pool).toContain(await line.innerText());
    await expect(dialog.locator('.choice-option')).toHaveCount(0);
    // The ready chevron bobs; this is ordinary focused-button activation.
    await next.press('Enter');
    await expect(dialog).toBeHidden();
    expect(await speaking).toBe(true);
    await waitForPlayerControl(page);
}

/*
 * One stage, the last: every member of the group stands (the teacher, both
 * students and the shiny one), so every body is drawn and spoken to once.
 * The `initial` and `induction` stages were their own tests until 2026-10-22
 * (~20s of the suite on two pinned CPUs) and drew a subset of the same
 * bodies through the same code. What differed between the stages is the
 * line table's, and it is unit-pinned in `square-pois.spec.ts` ("cultivator
 * Psyduck progression"): who stands at each stage ("stands alone initially,
 * gathers two students at induction…"), the teacher's opening line before and
 * after Act 1 and each student's induction and late pair ("opens with the
 * first saying…"), and the shiny coat.
 */
const STAGE_BEATS = ['act1.guild-induction', 'square.charter', 'act1.complete'];

// Persisted beats are rendering preconditions, not earned-story proof.
// Induction also makes the charter due; spend its opening here so the real
// Team Log onboarding does not own this appearance probe's input. Rebuild
// because the actual district resolves appearance on entry. The test's own
// warm reset (`resetOptions`), not a second one.
test.use({ resetOptions: { beats: [...HUB_ENTRY_BEATS, ...STAGE_BEATS], rebuild: true } });

test('cultivator group renders and speaks after Act 1', async ({ game }) => {
    const { page } = game;
    await game.skipWithoutAssets();
    await waitForPlayerControl(page);
    const present = [TEACHER, ...STUDENTS];
    await expect.poll(async () => (await sprites(page)).length).toBe(present.length);
    const bodies = await sprites(page);
    const at = await standing(page);
    expect(await page.evaluate(() => (window as any).__pmdTestApi.squareV5()?.layout)).toBe('v5');
    for (const npc of present) {
        const spot = at.get(npc.id);
        expect(spot, `${npc.id} stands on the square`).toBeDefined();
        const body = bodies.find(row => row.x === spot!.x && row.y === spot!.y);
        expect(body, `${npc.id} at the square's spot for it`).toMatchObject({
            texture: `Idle_Anim_0054_${npc.variant}`, x: spot!.x, y: spot!.y,
            visible: true, alpha: 1,
            animKey: `0054_${npc.variant}_Idle_${npc.facing}`, animPlaying: true,
        });
        expect(body?.animFrames).toBeGreaterThan(1);
        expect(body?.w).toBeGreaterThan(0);
        expect(body?.h).toBeGreaterThan(0);
    }
    expect(bodies.filter(body => body.texture.endsWith(SHINY))).toHaveLength(1);

    // Existing real camera diagnostic frames the teacher's group. It
    // does not teleport actors or claim that this proves walking paths.
    const teacher = at.get(TEACHER.id)!;
    expect(await page.evaluate(({ x, y }) => (window as unknown as {
        __pmdTestApi: CultivatorApi;
    }).__pmdTestApi.cameraFly({ fromX: x, fromY: y, toX: x, toY: y,
        ms: 0, refollow: false }), teacher)).toBe(true);
    const frame = await page.evaluate(() => (window as unknown as {
        __pmdTestApi: CultivatorApi;
    }).__pmdTestApi.phaserLoop()?.frame);
    if (frame === undefined) throw new Error('Missing actual Phaser render loop');
    await page.waitForFunction(previous => {
        const loop = (window as unknown as { __pmdTestApi: CultivatorApi }).__pmdTestApi.phaserLoop();
        return loop !== null && loop.frame > previous;
    }, frame);
    const framed = await sprites(page);
    const viewport = await page.evaluate(() => (window as unknown as {
        __pmdTestApi: CultivatorApi;
    }).__pmdTestApi.cameraBounds());
    const nativeCanvas = await page.locator('canvas').first().evaluate(node => ({
        width: (node as HTMLCanvasElement).width, height: (node as HTMLCanvasElement).height,
    }));
    expect(viewport).not.toBeNull();
    expect(nativeCanvas.width).toBeGreaterThan(0);
    expect(nativeCanvas.height).toBeGreaterThan(0);
    const canvas = await page.locator('canvas').first().boundingBox();
    expect(canvas).not.toBeNull();
    for (const body of framed) {
        expect(body.camScroll).not.toBeNull();
        if (!body.camScroll || !canvas || !viewport) throw new Error('Missing actual group camera/canvas');
        expect(viewport.viewWidth).toBeGreaterThan(0);
        expect(viewport.viewHeight).toBeGreaterThan(0);
        // Camera.preRender projects into GAME pixels around its centre.
        // installDevicePixelCanvas keeps that camera space, while its draw
        // matrices scale to the independently sized DEVICE-pixel backing.
        // The final canvas CSS box supplies the device-to-CSS conversion.
        const cameraX = (body.x - body.camScroll.x) * body.camScroll.zoom +
            viewport.viewWidth / 2 * (1 - body.camScroll.zoom);
        const cameraY = (body.y - body.camScroll.y) * body.camScroll.zoom +
            viewport.viewHeight / 2 * (1 - body.camScroll.zoom);
        const backingX = cameraX * nativeCanvas.width / viewport.viewWidth;
        const backingY = cameraY * nativeCanvas.height / viewport.viewHeight;
        const screenX = backingX * canvas.width / nativeCanvas.width;
        const screenY = backingY * canvas.height / nativeCanvas.height;
        // Real body centres must lie within the rendered canvas crop.
        expect(screenX).toBeGreaterThan(0);
        expect(screenX).toBeLessThan(canvas.width);
        expect(screenY).toBeGreaterThan(0);
        expect(screenY).toBeLessThan(canvas.height);
    }
    await test.info().attach('cultivator-complete', {
        body: await page.screenshot(), contentType: 'image/png',
    });
    await test.info().attach('cultivator-complete-native-bodies', {
        body: JSON.stringify(await sprites(page), null, 2), contentType: 'application/json',
    });
    await converse(page, TEACHER.id, [COPY.cultivator['13']]);
    await converse(page, STUDENTS[0].id, [COPY['cultivator-student-a']['3'], COPY['cultivator-student-a']['4']]);
    await converse(page, STUDENTS[1].id, [COPY['cultivator-student-b']['3'], COPY['cultivator-student-b']['4']]);
    await converse(page, STUDENTS[2].id, [COPY['cultivator-student-shiny']['1'], COPY['cultivator-student-shiny']['2']]);
    // Accessory painting remains an operator deliverable. These cases
    // cover the explicitly allowed plain sprites and representative copy.
});
