import type { Page } from '@playwright/test';
import { expect, test } from '../helpers/fixtures';
import { waitForPlayerControl } from '../helpers/walk';
import { CELL_PX } from '../../src/app/shared/lib/home-draw/furniture-draw';
import { ROOM_ORIGIN } from '../../src/app/features/home/scenes/room-map';

/**
 * The back room is a door, not a dialog (owner playtest 2026-11-21:
 * "there should be a door to the backroom … that you can walk to and it
 * auto transitions to the next room … when i leave the house, it doesn't
 * open the dialog to ask if i want to leave or go to the backroom").
 *
 * One journey with real keys, on a house with the back room deed: in by
 * the front door, up into the door in the main room's back wall (no key
 * but the arrow), into the back room at its own door; down out of that
 * door onto the main room's step; then [E] at the front door, which goes
 * straight out to the camp with no rooms dialog on the way.
 *
 * Everything else is a unit spec's: where the door is and what it reserves
 * (`placement.spec.ts`), where each side of it leads (`room-map.spec.ts`),
 * the walk-into rule, [E] on its step and the front door leaving with no
 * dialog (`home-room.scene.spec.ts`), and the old layouts' pieces on it going
 * to storage with their notice (`layout-reconcile.spec.ts`,
 * `home-editor.store.spec.ts`).
 */

test.describe.configure({ mode: 'serial' });

// NOTE: page.evaluate callbacks serialize into the browser — reference the
// hook via window inside each callback, never via Node-scope helpers.

interface InnerDoorState {
    at: { x: number; y: number };
    intent: 'up' | 'down';
    wall: { x: number; y: number } | null;
    to: string;
}

interface RoomState {
    inside: boolean;
    roomId: string | null;
    swallowed: boolean;
    innerDoor: InnerDoorState | null;
    walkerCell: { x: number; y: number } | null;
    /** Where the last inner door gave the walker back (`PlotScene.innerDoorArrival`). */
    doorArrival: { roomId: string; cell: { x: number; y: number } } | null;
}

function roomState(page: Page): Promise<RoomState | null> {
    return page.evaluate(() => (window as any).__pmdTestApi.homeInteract());
}

/** The player's key for an action, from their own bindings. */
function keyFor(page: Page, action: string): Promise<string> {
    return page.evaluate(id => (window as any).__pmdTestApi.inputBindings()[id].keys[0] as string, action);
}

/** A cell's middle in the room scene's world. */
function cellCentre(cell: { x: number; y: number }): { x: number; y: number } {
    return { x: ROOM_ORIGIN.x + (cell.x + 0.5) * CELL_PX, y: ROOM_ORIGIN.y + (cell.y + 0.5) * CELL_PX };
}

/** Stand in `roomId`, the curtain up and the walker the player's again. */
async function waitInRoom(page: Page, roomId: string): Promise<RoomState> {
    await page.waitForFunction(
        expected => {
            const api = (window as any).__pmdTestApi;
            const state = api.homeInteract();
            // The curtain gone too (`camp-3d-default`'s read): an inner door's reveal is the same card.
            return api.currentScene() === 'HomeRoomScene' && state?.inside && state.roomId === expected
                && !document.querySelector('app-scene-loading-curtain .curtain');
        },
        roomId,
        { timeout: 60_000 },
    );
    await waitForPlayerControl(page);
    return (await roomState(page))!;
}

/** Stand the walker one cell short of the door's step, on the side it is walked into from. */
async function standBefore(page: Page, door: InnerDoorState): Promise<void> {
    const before = { x: door.at.x, y: door.at.y + (door.intent === 'up' ? 1 : -1) };
    const at = cellCentre(before);
    expect(await page.evaluate(({ x, y }) => (window as any).__pmdTestApi.placeWalker(x, y), at)).toBe(true);
    await expect.poll(async () => (await roomState(page))?.walkerCell).toEqual(before);
}

/**
 * Walk INTO the door with the arrow key held until the room on screen is
 * the one it leads to (never a timed hold), then let go. The room changes
 * under the loading card and the walker is held on the far side's door
 * until the card has lifted (`walkThroughInnerDoor`). Before 2026-11-22 the
 * walker was given back under the card and the held key walked them a cell
 * on, unseen ({3,4} for the back room's {3,5}).
 *
 * The arrivals below read `doorArrival`, the cell the game gave the walker
 * back on, never the live `walkerCell`. The key let go of here is a round
 * trip behind the room change. On a slow runner that round trip outlasts
 * the card, and a key still held once the room is on screen walks on into
 * it by design (nightly 47494281938 read {9,4} for the main room's {9,1}).
 */
async function walkThrough(page: Page, door: InnerDoorState): Promise<void> {
    const key = door.intent === 'up' ? 'ArrowUp' : 'ArrowDown';
    try {
        await page.keyboard.down(key);
        await page.waitForFunction(
            expected => (window as any).__pmdTestApi.homeInteract()?.roomId === expected,
            door.to,
            { timeout: 30_000 },
        );
    } finally {
        await page.keyboard.up(key);
    }
}

/** No dialog of any kind is on screen: the rooms chooser is gone for good. */
async function expectNoDialog(page: Page, where: string): Promise<void> {
    await expect(page.getByRole('dialog'), `no dialog ${where}`).toHaveCount(0);
}

/**
 * A house with the back room deed (tier 3), on the plot, then in by the
 * front door. From the square the west road takes the player there; a
 * player already on the camp (out of the house by its front door) just
 * goes back in.
 */
async function enterHouseWithBackRoom(page: Page): Promise<RoomState> {
    await page.evaluate(async () => {
        const api = (window as any).__pmdTestApi;
        if (api.currentScene() === 'PlotScene') return;
        api.pickTerrain('forest');
        await api.setHomeTier(3);
        await api.openPlot();
    });
    await page.waitForFunction(
        () => (window as any).__pmdTestApi.currentScene() === 'PlotScene' && !!(window as any).__pmdTestApi.playerPos(),
        undefined,
        { timeout: 60_000 },
    );
    await expect(async () => {
        expect(await page.evaluate(() => (window as any).__pmdTestApi.openPlotHouse())).toBe(true);
    }).toPass({ timeout: 60_000 });
    return waitInRoom(page, 'main');
}

/** [E] at the main room's front door (the bottom edge's middle, `roomDoor`): out to the camp with no dialog on the way. */
async function leaveByFrontDoor(page: Page, interactKey: string): Promise<void> {
    expect((await roomState(page))?.roomId).toBe('main');
    const door = { x: 5, y: 7 };
    expect(await page.evaluate(({ x, y }) => (window as any).__pmdTestApi.placeWalker(x, y), cellCentre(door))).toBe(true);
    await expect.poll(async () => (await roomState(page))?.walkerCell).toEqual(door);
    await page.waitForFunction(() => !(window as any).__pmdTestApi.homeInteract()?.swallowed, undefined, { timeout: 30_000 });
    await page.keyboard.press(interactKey);
    await expectNoDialog(page, 'after [E] at the front door');
    await page.waitForFunction(() => (window as any).__pmdTestApi.currentScene() === 'PlotScene', undefined, { timeout: 60_000 });
    await expectNoDialog(page, 'on the way out by the front door');
}

test('walks into the back room through its door and out again, and the front door leads straight outside', async ({ game }) => {
    const { page } = game;
    await game.skipWithoutAssets();
    const interactKey = await keyFor(page, 'home.interact');

    // ── In by the front door: the main room, with the back room's door in its back wall.
    const main = await enterHouseWithBackRoom(page);
    expect(main.innerDoor, 'the main room has the door to the back room').toMatchObject({
        intent: 'up', to: 'ext', at: { y: 1 }, wall: { y: 0 },
    });
    await expectNoDialog(page, 'on entering the house');

    // ── Up into the door: the back room, at its own door, no dialog, no key but the arrow.
    await standBefore(page, main.innerDoor!);
    await walkThrough(page, main.innerDoor!);
    const back = await waitInRoom(page, 'ext');
    expect(back.innerDoor, 'the back room\'s own door leads back to the main room').toMatchObject({ intent: 'down', to: 'main' });
    expect(back.doorArrival, 'in at the back room\'s door').toEqual({ roomId: 'ext', cell: back.innerDoor!.at });
    await expectNoDialog(page, 'in the back room');

    // ── Down out of the back room's door: onto the main room's step, under its door.
    await standBefore(page, back.innerDoor!);
    await walkThrough(page, back.innerDoor!);
    const again = await waitInRoom(page, 'main');
    expect(again.doorArrival, 'out onto the step in front of the back room\'s door').toEqual({ roomId: 'main', cell: main.innerDoor!.at });

    // ── [E] at the front door: straight outside, never a chooser.
    await leaveByFrontDoor(page, interactKey);
});
