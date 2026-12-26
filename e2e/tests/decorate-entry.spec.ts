import type { Locator, Page } from '@playwright/test';
import { expect, test } from '../helpers/fixtures';
import { waitForPlayerControl, walkerRested } from '../helpers/walk';

/**
 * The Decorate entry survives every way through the base (owner playtest
 * 2026-11-20: "sometimes there was no Decorate menu at all", and the
 * operator could not make it happen by hand). One journey, real keys only:
 * the yard, through the house's door by the walk-up and E, J into walk mode
 * and the editor's 3D with F, Escape out of it, F in and F to finish, then
 * back in 2D (the suite's pin) out of the door with E, back in, and the yard's own
 * Decorate walking in and opening the editor on the Yard, where Done puts
 * the player back on the camp spot they pressed it on, facing as they were
 * (owner playtest 2026-11-21), even after a switch to the room's tab. After each step
 * Decorate is in the dock, enabled, and its rule (`homeEditor.state().entry`)
 * says what it does there.
 *
 * Everything else is a unit spec's: the rule over every state the brief
 * listed (`decorate-entry.spec.ts`), the dock, F and Y, and the Plot / room
 * copy swap keeping the pad's Y (`home-editor.component.spec.ts`), the
 * store's door, the F-then-walk-out race and `openOnYard`
 * (`home-editor.store.spec.ts`), each scene's door, the walk-in and the
 * walk back out (`decorate-door.scene.spec.ts`), the spot's parser
 * (`decorate-return.spec.ts`), and the 3D camera's framing kept and given
 * back (`camp-3d-walk.service.spec.ts`).
 */

test.describe.configure({ mode: 'serial' });

// NOTE: page.evaluate callbacks serialize into the browser — reference the
// hook via window inside each callback, never via Node-scope helpers.

type EntryKind = 'hidden' | 'open' | 'walk-in' | 'blocked';

/** The player's key for an action, from their own bindings. */
function keyFor(page: Page, action: string): Promise<string> {
    return page.evaluate(id => (window as any).__pmdTestApi.inputBindings()[id].keys[0] as string, action);
}

function editorState(page: Page): Promise<{ open: boolean; roomId: string | null; entry: { kind: EntryKind } }> {
    return page.evaluate(() => (window as any).__pmdTestApi.homeEditor.state());
}

/** Decorate in the dock, or in the 3D camp's row at the top left: visible, enabled, and the rule's `kind` for where the player stands. */
async function expectDecorate(page: Page, kind: 'open' | 'walk-in', where: string): Promise<void> {
    const button = page.locator('app-hud-dock, app-view-3d-camera-tools').getByRole('button', { name: /Decorate$/ });
    await expect(button, `Decorate is on the screen ${where}`).toBeVisible();
    await expect(button, `Decorate is not disabled ${where}`).not.toHaveAttribute('aria-disabled', 'true');
    await expect.poll(async () => (await editorState(page)).entry.kind, { message: `Decorate's rule ${where}` }).toBe(kind);
}

/** Wait until a press of the interact key means something here (the door guard, a dialog). */
async function interactLive(page: Page): Promise<void> {
    await page.waitForFunction(() => {
        const state = (window as any).__pmdTestApi.homeInteract();
        return !!state && !state.swallowed;
    }, undefined, { timeout: 30_000 });
}

/** Stand in the room, with the walker the player's and the door's own fade over. */
async function waitInRoom(page: Page): Promise<void> {
    await page.waitForFunction(
        () => (window as any).__pmdTestApi.currentScene() === 'HomeRoomScene' && (window as any).__pmdTestApi.homeInteract()?.inside,
        undefined,
        { timeout: 60_000 },
    );
    await waitForPlayerControl(page);
}

/** Stand on the camp outside, the house drawn and the walker the player's. */
async function waitInYard(page: Page): Promise<void> {
    await page.waitForFunction(
        () => (window as any).__pmdTestApi.currentScene() === 'PlotScene' && (window as any).__pmdTestApi.plotBase()?.houseDrawn,
        undefined,
        { timeout: 60_000 },
    );
    await waitForPlayerControl(page);
}

/**
 * Up to the house's door with the arrow key held until the walk-up prompt
 * names the door (never a timed hold), then the interact key.
 */
async function walkInByTheDoor(page: Page, interactKey: string): Promise<void> {
    const door = await page.evaluate(() => (window as any).__pmdTestApi.plotBase().door as { x: number; y: number });
    expect(await page.evaluate(({ x, y }) => (window as any).__pmdTestApi.placeWalker(x, y + 40), door)).toBe(true);
    await page.keyboard.down('ArrowUp');
    try {
        await page.waitForFunction(() => (window as any).__pmdTestApi.districtStations()?.prompt === 'door', undefined, { timeout: 30_000 });
    } finally {
        await page.keyboard.up('ArrowUp');
    }
    await interactLive(page);
    await page.keyboard.press(interactKey);
    await waitInRoom(page);
}

test('Decorate is reachable after every way through the base: yard, door, J, F, Escape, out and back, and the yard\'s walk-in and back out', async ({ game }) => {
    // Two scene handoffs each way and one 3D mount, as `home-3d`'s journeys.
    test.slow();
    const { page } = game;
    await game.skipWithoutAssets();
    const interactKey = await keyFor(page, 'home.interact');
    const viewKey = await keyFor(page, 'home.view-3d');
    const editorKey = await keyFor(page, 'home.editor');
    await page.evaluate(async () => {
        const api = (window as any).__pmdTestApi;
        api.pickTerrain('forest');
        await api.setHomeTier(1);
        await api.openPlot();
    });

    // ── The yard: my own camp, Decorate offered as the walk in.
    await waitInYard(page);
    await expectDecorate(page, 'walk-in', 'in my own yard');

    // ── Through the door by the walk-up and E: the room's Decorate opens.
    await walkInByTheDoor(page, interactKey);
    await expectDecorate(page, 'open', 'in the room, walked in by the door');

    // ── J: walk mode in 3D. The scene keeps its door behind the view.
    await page.keyboard.press(viewKey);
    const walkCanvas = page.locator('app-home-3d-walk-host canvas');
    await expect(walkCanvas).toBeVisible({ timeout: 30_000 });
    await expectDecorate(page, 'open', 'in the room, walking in 3D');

    // ── F opens the editor, in 3D as the room is; Escape leaves it, back to
    // the walk in 3D and never a 2D editor (owner 2026-12-21); F opens it
    // again and F is Done.
    // F from the room itself, not from a focused dock button.
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
    await page.keyboard.press(editorKey);
    await expect.poll(async () => (await editorState(page)).open).toBe(true);
    const docked = page.getByRole('dialog', { name: 'Your home in 3D' });
    await expect(docked, 'the room is in 3D, so the editor opens in 3D').toBeVisible({ timeout: 30_000 });
    // Walk mode's picture is held over the editor's view until that view has
    // drawn, and keys are ignored while it holds (owner playtest 2026-11-29):
    // Escape waits for the hold to go, on state, never a timer.
    await page.waitForFunction(() => (window as any).__pmdTestApi.view3dLayers().hold !== 'holding', undefined, { timeout: 60_000 });
    // The Bag is open on an empty-handed open, so one Escape is the way out
    // (`back`).
    await page.keyboard.press('Escape');
    await expect(docked).toBeHidden();
    await expect.poll(async () => (await editorState(page)).open).toBe(false);
    await wait3dStanding(page, 'walk');
    await expectDecorate(page, 'open', 'in the room, after Escape left the editor');
    await waitForPlayerControl(page);
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
    await page.keyboard.press(editorKey);
    await expect.poll(async () => (await editorState(page)).open).toBe(true);
    await expect(docked).toBeVisible({ timeout: 30_000 });
    await wait3dStanding(page, 'editor');
    await page.keyboard.press(editorKey);
    await expect.poll(async () => (await editorState(page)).open).toBe(false);
    await wait3dStanding(page, 'walk');
    await expectDecorate(page, 'open', 'in the room, after F opened the editor and closed it');

    // ── The room in 2D again, for the doors below: the suite's pin, where a
    // failure of the 3D would leave a player.
    await waitForPlayerControl(page);
    await page.evaluate(() => (window as any).__pmdTestApi.homeRendererPreference.pin2d());
    await expect(walkCanvas).toBeHidden({ timeout: 30_000 });
    await expectDecorate(page, 'open', 'in the room, back in 2D');

    // ── Out of the door with E (one room: straight out), and the yard's Decorate again.
    await interactLive(page);
    await page.keyboard.press(interactKey);
    await waitInYard(page);
    await expectDecorate(page, 'walk-in', 'in the yard, walked out of the house');

    // ── Back in: the room's Decorate again, on a re-entered room scene.
    await walkInByTheDoor(page, interactKey);
    await expectDecorate(page, 'open', 'in the room, re-entered');

    // ── Out, and the yard's Decorate by its key from a spot off the door:
    // through the door, and the editor opens on the Yard.
    await interactLive(page);
    await page.keyboard.press(interactKey);
    await waitInYard(page);
    await expectDecorate(page, 'walk-in', 'in the yard, out again');
    const door = await page.evaluate(() => (window as any).__pmdTestApi.plotBase().door as { x: number; y: number });
    expect(await page.evaluate(({ x, y }) => (window as any).__pmdTestApi.placeWalker(x, y + 40), door)).toBe(true);
    await walkerRested(page);
    const stood = await standing(page);
    await page.keyboard.press(editorKey);
    await page.waitForFunction(() => (window as any).__pmdTestApi.currentScene() === 'HomeRoomScene', undefined, { timeout: 60_000 });
    await expect.poll(() => editorState(page), { timeout: 30_000 }).toMatchObject({ open: true, roomId: 'yard' });
    // To the house's own room in the editor and back to the Yard: a tab is
    // not a way out, and the close still knows where the player came from.
    await page.evaluate(() => (window as any).__pmdTestApi.homeEditor.room(0));
    await expect.poll(async () => (await editorState(page)).roomId).toBe('main');

    // ── Done (owner playtest 2026-11-21: "when i leave the 3d editor when
    // outside, it puts me back in my house even though i was never in
    // there decorating"): back on the camp, on the spot, facing as before.
    // In 3D, Done is the surface bar's large button, not the docked editor's
    // (owner playtest 2026-11-21); in 2D it is the editor's own.
    await page.getByRole('button', { name: 'Done', exact: true }).click();
    await waitInYard(page);
    expect(await standing(page), 'Done puts the player back where they pressed Decorate').toEqual(stood);
    expect((await editorState(page)).open).toBe(false);
    await expectDecorate(page, 'walk-in', 'in the yard, after the yard\'s Decorate and Done');
});

/** Where the walker stands and the way it faces: what the yard's Decorate gives back. */
function standing(page: Page): Promise<{ at: { x: number; y: number } | null; facing: string | null; scene: string }> {
    return page.evaluate(() => {
        const api = (window as any).__pmdTestApi;
        return { at: api.playerPos(), facing: api.playerFacing(), scene: api.currentScene() };
    });
}

/**
 * Done in 3D: the surface bar's large button. The 2D editor stays mounted
 * under the surface with its own Done, which the player cannot see there.
 */
function doneIn3d(page: Page): Locator {
    return page.getByRole('dialog', { name: 'Your home in 3D' }).getByRole('button', { name: 'Done', exact: true });
}

/** A layer sample (`__pmdTestApi.view3dLayers`), one per animation frame. */
interface LayerSample {
    t: number;
    layer: 'hold' | 'curtain' | 'black' | '2d' | '3d' | 'none';
    hold: 'holding' | 'lifting' | null;
    curtainUp: boolean;
    walk: boolean;
    camp: boolean;
    editor: boolean;
}

interface LayerRun {
    durationMs: number;
    samples: LayerSample[];
    /** Every CDN or app request started inside the window, as its path. */
    requests: string[];
}

/** Sample which layer is on screen every animation frame, in the page, until `stopLayers`. */
async function startLayers(page: Page): Promise<void> {
    await page.evaluate(() => {
        const w = window as any;
        performance.setResourceTimingBufferSize(100_000);
        const startedAt = performance.now();
        const run = { startedAt, samples: [] as unknown[], stop: false };
        w.__decorateLayers = run;
        const tick = (): void => {
            if (run.stop) return;
            const probe = w.__pmdTestApi.view3dLayers();
            run.samples.push({
                t: Math.round(performance.now() - startedAt),
                layer: probe.layer,
                hold: probe.hold,
                curtainUp: probe.curtainUp,
                walk: probe.walk,
                camp: probe.camp,
                editor: probe.editor,
            });
            requestAnimationFrame(tick);
        };
        tick();
    });
}

/**
 * Wait until the incoming 3D view stands on its own (30 frames in a row on
 * the 3D layer, no hold and no curtain), then stop sampling. A state wait:
 * the frames are counted in the page, on its own clock.
 */
async function stopLayersOn3d(page: Page, surface: 'walk' | 'camp' | 'editor'): Promise<LayerRun> {
    await page.waitForFunction(name => {
        const run = (window as any).__decorateLayers;
        const recent = run.samples.slice(-30);
        return recent.length === 30 && recent.every((s: any) => s.layer === '3d' && !s.hold && !s.curtainUp && s[name]);
    }, surface, { timeout: 60_000, polling: 'raf' });
    return page.evaluate(() => {
        const run = (window as any).__decorateLayers;
        run.stop = true;
        const endedAt = performance.now();
        const requests = (performance.getEntriesByType('resource') as PerformanceResourceTiming[])
            .filter(entry => entry.startTime >= run.startedAt && entry.startTime <= endedAt)
            .map(entry => entry.name.replace(/^https?:\/\/[^/]+\//, '').replace(/\?.*$/, ''));
        return { durationMs: Math.round(endedAt - run.startedAt), samples: run.samples, requests };
    });
}

/**
 * The 3D view the player arrived in stands on its own: on screen with
 * Phaser's canvas hidden, no hold and no curtain. What a swap's samples must
 * start from, because they blame any 2D frame on the swap.
 *
 * Being OPEN (`camp3dWalk.isOpen()`, `view3dLayers().walk`) is not that: a
 * view is open from the moment it starts to mount. The arrival's curtain
 * waits for its first frame only so long (the camp's
 * `BALANCE.sceneLoading.timeLimitMs`, the room's `HOME_3D_WALK.doorHoldMs`)
 * and then shows the 2D picture until that frame comes. Until 2026-12-06
 * this test pressed F on "open" alone; a local run sampled the curtain still
 * down at the press, and a slower box lifts it onto the 2D picture first,
 * which is the 2D frame nightly 47631827293 blamed on the yard's Decorate.
 * Read on the page's own frames, as `stopLayersOn3d` reads.
 */
async function wait3dStanding(page: Page, surface: 'walk' | 'camp' | 'editor'): Promise<void> {
    await page.waitForFunction(name => {
        const probe = (window as any).__pmdTestApi.view3dLayers();
        return probe.layer === '3d' && !probe.hold && !probe.curtainUp && probe[name];
    }, surface, { timeout: 60_000, polling: 'raf' });
}

/** The run's layer changes, for the message and the diagnostics line. */
function layerChanges(run: LayerRun): string {
    return run.samples
        .filter((s, i) => i === 0 || s.layer !== run.samples[i - 1].layer)
        .map(s => `${s.t}ms ${s.layer}`)
        .join(' → ');
}

/** The 2D layer was never the one on screen, and what the swap cost (printed, never asserted). */
function expectNever2d(run: LayerRun, what: string): void {
    const shown2d = run.samples.filter(s => s.layer === '2d');
    const held = run.samples.filter(s => s.hold === 'holding').length;
    const sprites = run.requests.filter(path => /\.(png|webp|json)$/.test(path) && !/models\//.test(path)).length;
    // Diagnostics for the handoff, read off the run, never asserted on.
    console.log(`[decorate-3d] ${what}: ${run.durationMs}ms, ${run.samples.length} frames, held ${held}, `
        + `${run.requests.length} requests (${sprites} image/atlas files) — ${layerChanges(run)}`);
    expect(shown2d.length, `the 2D view is never on screen in 3D: ${what} (${layerChanges(run)})`).toBe(0);
}

test('Decorate in 3D stays in 3D both ways, in the room and from the yard: a held picture, never the 2D view', async ({ game }) => {
    // Four 3D mounts and two scene handoffs each way, as the journey above.
    test.slow();
    const { page } = game;
    await game.skipWithoutAssets();
    const interactKey = await keyFor(page, 'home.interact');
    const editorKey = await keyFor(page, 'home.editor');
    await page.evaluate(async () => {
        const api = (window as any).__pmdTestApi;
        api.pickTerrain('forest');
        await api.setHomeTier(1);
        // The camp and the room in 3D, as a player has them (the reset pins 2D).
        api.campRendererPreference.clear();
        api.homeRendererPreference.clear();
        await api.openPlot();
    });
    await waitInYard(page);
    await wait3dStanding(page, 'camp');

    // ── The yard's Decorate from the camp in 3D: through the door under the
    // curtain, onto the docked editor's camp, never the 2D yard pane.
    const door = await page.evaluate(() => (window as any).__pmdTestApi.plotBase().door as { x: number; y: number });
    expect(await page.evaluate(({ x, y }) => (window as any).__pmdTestApi.placeWalker(x, y + 40), door)).toBe(true);
    await walkerRested(page);
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
    await startLayers(page);
    await page.keyboard.press(editorKey);
    await expect.poll(() => editorState(page), { timeout: 60_000 }).toMatchObject({ open: true, roomId: 'yard' });
    expectNever2d(await stopLayersOn3d(page, 'editor'), 'the yard\'s Decorate, camp 3D → the editor\'s camp');

    // ── Done: back out under the curtain onto the camp in 3D.
    await startLayers(page);
    await doneIn3d(page).click();
    await waitInYard(page);
    expectNever2d(await stopLayersOn3d(page, 'camp'), 'Done on the yard, the editor\'s camp → camp 3D');

    // ── Into the house in 3D, then F in the room: walk mode → the editor's room.
    await walkInByTheDoor(page, interactKey);
    await wait3dStanding(page, 'walk');
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
    await startLayers(page);
    await page.keyboard.press(editorKey);
    await expect.poll(async () => (await editorState(page)).open).toBe(true);
    const editorRun = await stopLayersOn3d(page, 'editor');
    expectNever2d(editorRun, 'F in the room, walk 3D → the editor\'s room');
    expect(editorRun.samples.some(s => s.hold === 'holding'), 'the walk view\'s picture is held while the editor\'s builds').toBe(true);

    // ── Done in the room: the editor's room → walk mode.
    await startLayers(page);
    await doneIn3d(page).click();
    await expect.poll(async () => (await editorState(page)).open).toBe(false);
    const walkRun = await stopLayersOn3d(page, 'walk');
    expectNever2d(walkRun, 'Done in the room, the editor\'s room → walk 3D');
    expect(walkRun.samples.some(s => s.hold === 'holding'), 'the editor\'s picture is held while walk mode builds').toBe(true);
    await waitForPlayerControl(page);
});
