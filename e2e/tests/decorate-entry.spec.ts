import type { Page } from '@playwright/test';
import { expect, test } from '../helpers/fixtures';
import { waitForPlayerControl, walkerRested } from '../helpers/walk';

/**
 * The Decorate entry survives every way through the base (owner playtest
 * 2026-11-20: "sometimes there was no Decorate menu at all", and the
 * operator could not make it happen by hand). One journey, real keys only:
 * the yard, through the house's door by the walk-up and E, J into walk mode
 * and the editor's 3D with F, Escape down to the 2D editor, F to finish,
 * J back to 2D, out of the door with E, back in, and the yard's own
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

/** Decorate in the dock: visible, enabled, and the rule's `kind` for where the player stands. */
async function expectDecorate(page: Page, kind: 'open' | 'walk-in', where: string): Promise<void> {
    const button = page.locator('app-hud-dock').getByRole('button', { name: /Decorate$/ });
    await expect(button, `Decorate is in the dock ${where}`).toBeVisible();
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

    // ── F opens the editor, in 3D now that J chose it; Escape drops the 3D
    // view to the 2D editor, still open; F again is Done.
    // F from the room itself, not from a focused dock button.
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
    await page.keyboard.press(editorKey);
    await expect.poll(async () => (await editorState(page)).open).toBe(true);
    const docked = page.getByRole('dialog', { name: 'Your home in 3D' });
    await expect(docked, 'J stored 3D, so the editor opens in 3D').toBeVisible({ timeout: 30_000 });
    // The Bag is open on an empty-handed open, so one Escape is the way
    // down to the 2D editor (`back`), which stays open.
    await page.keyboard.press('Escape');
    await expect(docked).toBeHidden();
    expect((await editorState(page)).open).toBe(true);
    await page.keyboard.press(editorKey);
    await expect.poll(async () => (await editorState(page)).open).toBe(false);
    await expectDecorate(page, 'open', 'in the room, after Escape took the editor down to 2D and F closed it');

    // ── J again: back to the 2D room.
    await waitForPlayerControl(page);
    await page.keyboard.press(viewKey);
    await expect(walkCanvas).toBeHidden({ timeout: 30_000 });
    await expectDecorate(page, 'open', 'in the room, after J twice');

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
