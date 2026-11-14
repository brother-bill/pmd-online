/**
 * The dungeon's Dev tools buttons (Dev tools → Dungeon and → Pokémon), which
 * are also its hotkeys: `nextFloor` (N) and `bossFloor` (G) behind the
 * floor-skip switch, `generator` (ESC) behind its own switch, and
 * `spriteViewer` (V, the gate alone: it opens a tool and changes nothing).
 *
 * The hub reaches them through the live scene's `devAction`, so a button
 * works with a pad or a touch screen and with no switch on: a click is an
 * explicit ask, a hotkey is not.
 */
export type DungeonDevAction = 'nextFloor' | 'bossFloor' | 'generator' | 'spriteViewer';

/** Why a dungeon button did nothing. */
export type DungeonDevRefusal = 'gate' | 'not-in-dungeon' | 'no-run' | 'boss-floor';

/** The slice of the live scene a dungeon button needs: only `DungeonScene` has it. */
interface DungeonDevScene {
    devAction(action: DungeonDevAction): DungeonDevRefusal | null;
}

function isDungeonDevScene(scene: unknown): scene is DungeonDevScene {
    return (
        typeof scene === 'object' &&
        scene !== null &&
        typeof (scene as { devAction?: unknown }).devAction === 'function'
    );
}

/** Press a dungeon button on whatever scene is live. */
export function runDungeonDevAction(scene: unknown, action: DungeonDevAction): DungeonDevRefusal | null {
    if (!isDungeonDevScene(scene)) return 'not-in-dungeon';
    return scene.devAction(action);
}
