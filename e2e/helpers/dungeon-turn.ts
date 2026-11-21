import type { Page } from '@playwright/test';
import type { Tile } from '@singularity/pmd-capture/automation';

// Keep existing e2e imports stable; the shared library owns the implementation.
export { type Tile, leaderTile, takeTurn } from '@singularity/pmd-capture/automation';

/** The hooks the pointer waits below read (`test-api.service.ts`). */
interface PointerWaitApi {
    __pmdTestApi: {
        dungeonState(): {
            dungeonActive: boolean;
            turnNumber: number;
            player: { position: Tile } | null;
        };
        playerPromptOpen(): boolean;
        cameraSample(): { scrollX: number; scrollY: number; zoom: number } | null;
        shopCheckoutDiagnostics(): {
            scene: { inputOwners: Record<string, boolean> } | null;
        };
    };
    __pmdPointerCamera?: string;
}

/** A bound on each wait, never a stopwatch on the game: what the caller counts is turns. */
const POINTER_WAIT_MS = 30_000;

/**
 * Wait until a press on the dungeon canvas will be taken (#4540): the
 * leader's prompt is open, nothing that captures dungeon input is up (the
 * floor's title card, the ground menu, the move wheel, a dialog, the chat
 * box: `DungeonPointerWalk` refuses a click under any of them), and the
 * camera has held still across two frames, so a tile's client point read now
 * is still the tile when the press lands.
 *
 * The camera check keeps its last reading on `window`: the predicate runs
 * once per animation frame, so two equal readings are a frame apart.
 */
export async function waitForPointerReady(page: Page): Promise<void> {
    try {
        await page.waitForFunction(
            () => {
                const w = window as unknown as PointerWaitApi;
                const api = w.__pmdTestApi;
                if (!api.dungeonState().dungeonActive || !api.playerPromptOpen()) return false;
                const owners = api.shopCheckoutDiagnostics().scene?.inputOwners;
                if (!owners || Object.values(owners).some(Boolean)) return false;
                const cam = api.cameraSample();
                if (!cam) return false;
                const reading = `${cam.scrollX},${cam.scrollY},${cam.zoom}`;
                const steady = w.__pmdPointerCamera === reading;
                w.__pmdPointerCamera = reading;
                return steady;
            },
            undefined,
            { timeout: POINTER_WAIT_MS },
        );
    } catch (cause) {
        const state = await page.evaluate(() => {
            const api = (window as unknown as PointerWaitApi).__pmdTestApi;
            return {
                active: api.dungeonState().dungeonActive,
                promptOpen: api.playerPromptOpen(),
                inputOwners: api.shopCheckoutDiagnostics().scene?.inputOwners ?? null,
                camera: api.cameraSample(),
            };
        });
        throw new Error(`the dungeon never took a pointer press: ${JSON.stringify(state)} (${String(cause)})`);
    }
}

/**
 * Wait for the leader to stand on `tile` with its prompt open again: a click
 * walk that ended there, its last turn resolved. Returns the turn counter
 * read in that same frame.
 */
export async function waitForLeaderAt(page: Page, tile: Tile): Promise<number> {
    try {
        const handle = await page.waitForFunction(
            (goal: Tile) => {
                const api = (window as unknown as PointerWaitApi).__pmdTestApi;
                const state = api.dungeonState();
                const at = state.player?.position;
                if (!state.dungeonActive || !at || at.x !== goal.x || at.y !== goal.y) return false;
                // An object, not the bare count: a turn counter of 0 is falsy,
                // and `waitForFunction` would keep waiting on it.
                return api.playerPromptOpen() ? { turn: state.turnNumber } : false;
            },
            tile,
            { timeout: POINTER_WAIT_MS },
        );
        const settled = (await handle.jsonValue()) as { turn: number };
        return settled.turn;
    } catch (cause) {
        const state = await page.evaluate(() => {
            const s = (window as unknown as PointerWaitApi).__pmdTestApi.dungeonState() as unknown as {
                player: { position: Tile } | null;
                turnNumber: number;
                messages?: string[];
            };
            return { at: s.player?.position ?? null, turn: s.turnNumber, log: s.messages ?? [] };
        });
        throw new Error(`the leader never came to rest on (${tile.x},${tile.y}): ${JSON.stringify(state)} (${String(cause)})`);
    }
}
