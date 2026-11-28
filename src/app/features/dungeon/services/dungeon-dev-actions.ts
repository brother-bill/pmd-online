/**
 * The dungeon's Dev tools buttons (Dev tools → Dungeon and → Pokémon), which
 * are also its hotkeys: `nextFloor` (N) and `bossFloor` (G) behind the
 * floor-skip switch, `generator` (ESC) behind its own switch, and
 * `spriteViewer` (V, the gate alone: it opens a tool and changes nothing).
 * `defeatAll` has no hotkey: it fells every enemy on the floor through the
 * real defeat path (R79), so it is only ever an explicit click.
 *
 * The hub reaches them through the live scene's `devAction`, so a button
 * works with a pad or a touch screen and with no switch on: a click is an
 * explicit ask, a hotkey is not.
 */
export type DungeonDevAction = 'nextFloor' | 'bossFloor' | 'generator' | 'spriteViewer' | 'defeatAll';

/**
 * Why a dungeon button did nothing. The last three are `defeatAll`'s:
 * `party-guest` (only the floor's host owns the enemies in a party),
 * `not-your-turn` (it acts on the leader's open prompt, never mid-turn)
 * and `no-enemies` (nothing hostile is left).
 */
export type DungeonDevRefusal =
    | 'gate'
    | 'not-in-dungeon'
    | 'no-run'
    | 'boss-floor'
    | 'party-guest'
    | 'not-your-turn'
    | 'no-enemies';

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
