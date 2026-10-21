import type { Page } from '@playwright/test';
import { test, expect } from '../helpers/fixtures';
import { HUB_ENTRY_BEATS } from '../helpers/boot';
import { waitForPlayerControl } from '../helpers/walk';
import EN from '../../public/i18n/en.json';

const COPY = EN.story.square.townsfolk;
const NORMAL = '0000';
const SHINY = '0000/0001';
// Along the west road's south hedge since the owner's 2026-10-21 report
// (they stood in front of Kangaskhan's storage) — `square-pois.ts`.
const TEACHER = { id: 'cultivator', x: 284, y: 350, facing: 'up', variant: NORMAL };
const STUDENTS = [
    { id: 'cultivator-student-a', x: 260, y: 350, facing: 'right', variant: NORMAL },
    { id: 'cultivator-student-b', x: 312, y: 350, facing: 'left', variant: NORMAL },
    { id: 'cultivator-student-shiny', x: 236, y: 356, facing: 'right', variant: SHINY },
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

test.describe.configure({ mode: 'serial' });
for (const stage of ['initial', 'induction', 'complete'] as const) {
    const stageBeats = stage === 'initial' ? [] : stage === 'induction'
        ? ['act1.guild-induction', 'square.charter'] : ['act1.guild-induction', 'square.charter', 'act1.complete'];
    test.describe(`at ${stage}`, () => {
        // Persisted beats are rendering preconditions, not earned-story proof.
        // Induction also makes the charter due; spend its opening here so the
        // real Team Log onboarding does not own this appearance probe's input.
        // Rebuild because the actual district resolves appearance on entry.
        // The test's own warm reset (`resetOptions`), not a second one.
        test.use({ resetOptions: { beats: [...HUB_ENTRY_BEATS, ...stageBeats], rebuild: true } });

        test(`cultivator group renders and speaks at ${stage}`, async ({ game }) => {
            const { page } = game;
            await game.skipWithoutAssets();
            await waitForPlayerControl(page);
            const present = [TEACHER, ...STUDENTS.slice(0, stage === 'initial' ? 0 : stage === 'induction' ? 2 : 3)];
            await expect.poll(async () => (await sprites(page)).length).toBe(present.length);
            const bodies = await sprites(page);
            for (const npc of present) {
                const body = bodies.find(row => row.x === npc.x && row.y === npc.y);
                expect(body, `${npc.id} at its authored native anchor`).toMatchObject({
                    texture: `Idle_Anim_0054_${npc.variant}`, x: npc.x, y: npc.y,
                    visible: true, alpha: 1,
                    animKey: `0054_${npc.variant}_Idle_${npc.facing}`, animPlaying: true,
                });
                expect(body?.animFrames).toBeGreaterThan(1);
                expect(body?.w).toBeGreaterThan(0);
                expect(body?.h).toBeGreaterThan(0);
            }
            for (const absent of STUDENTS.filter(npc => !present.includes(npc))) {
                expect(bodies.some(row => row.x === absent.x && row.y === absent.y)).toBe(false);
            }
            expect(bodies.filter(body => body.texture.endsWith(SHINY))).toHaveLength(stage === 'complete' ? 1 : 0);

            // Existing real camera diagnostic frames the west road's hedge. It
            // does not teleport actors or claim that this proves walking paths.
            expect(await page.evaluate(() => (window as unknown as {
                __pmdTestApi: CultivatorApi;
            }).__pmdTestApi.cameraFly({ fromX: 280, fromY: 350, toX: 280, toY: 350,
                ms: 0, refollow: false }))).toBe(true);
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
            await test.info().attach(`cultivator-${stage}`, {
                body: await page.screenshot(), contentType: 'image/png',
            });
            await test.info().attach(`cultivator-${stage}-native-bodies`, {
                body: JSON.stringify(await sprites(page), null, 2), contentType: 'application/json',
            });
            await converse(page, TEACHER.id, [COPY.cultivator[stage === 'complete' ? '13' : '1']]);
            if (stage !== 'initial') {
                const first = stage === 'complete' ? '3' : '1';
                const second = stage === 'complete' ? '4' : '2';
                await converse(page, STUDENTS[0].id, [COPY['cultivator-student-a'][first], COPY['cultivator-student-a'][second]]);
                await converse(page, STUDENTS[1].id, [COPY['cultivator-student-b'][first], COPY['cultivator-student-b'][second]]);
            }
            if (stage === 'complete') {
                await converse(page, STUDENTS[2].id, [COPY['cultivator-student-shiny']['1'], COPY['cultivator-student-shiny']['2']]);
            }
            // Accessory painting remains an operator deliverable. These cases
            // cover the explicitly allowed plain sprites and representative copy.
        });
    });
}
