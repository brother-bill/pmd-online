import { BALANCE } from '../../../shared/config/balance.config';
import { getDungeonById, type DungeonDef } from '../../../shared/config/dungeon-registry';

/** Separate from Tiny Woods' clears, missions and parked saves. */
export const TUTORIAL_DUNGEON_ID = 'tiny-woods-tutorial';

/** Optional handbook choice labels, shared by the scene and exhaustive dialogue inventory. */
export const TUTORIAL_JOURNAL_CHOICE_KEYS = {
    'keep-going': 'story.act1.tutorial.journal-choice.keep-going',
    read: 'story.act1.tutorial.journal-choice.read',
} as const;

/** Tiny Woods' look, without a registry entry or its progression identity. */
export function tutorialDungeonDef(): DungeonDef {
    return {
        ...getDungeonById('tiny-woods')!,
        id: TUTORIAL_DUNGEON_ID,
        floors: 1,
        index: 0,
    };
}

export const TUTORIAL_CAST_OPTIONS = [
    { id: 'lotad', parent: { species: 'Lotad', dexNo: 270 }, child: { species: 'Lotad', dexNo: 270 } },
    { id: 'sentret', parent: { species: 'Sentret', dexNo: 161 }, child: { species: 'Sentret', dexNo: 161 } },
    { id: 'starly', parent: { species: 'Starly', dexNo: 396 }, child: { species: 'Starly', dexNo: 396 } },
    { id: 'pachirisu', parent: { species: 'Pachirisu', dexNo: 417 }, child: { species: 'Pachirisu', dexNo: 417 } },
    { id: 'buizel', parent: { species: 'Buizel', dexNo: 418 }, child: { species: 'Buizel', dexNo: 418 } },
    { id: 'smeargle', parent: { species: 'Smeargle', dexNo: 235 }, child: { species: 'Smeargle', dexNo: 235 } },
    { id: 'shroomish', parent: { species: 'Shroomish', dexNo: 285 }, child: { species: 'Shroomish', dexNo: 285 } },
] as const;

export const TUTORIAL_CAST_ID = 'smeargle';

export function tutorialCast() {
    return TUTORIAL_CAST_OPTIONS.find(cast => cast.id === TUTORIAL_CAST_ID)!;
}

export const TUTORIAL_FLOOR = {
    items: ['apple_red', 'oran_berry', 'reviver_seed'],
    enemies: [
        { species: 'Fomantis', level: BALANCE.tutorialEnemyLevel },
        { species: 'Wingull', level: BALANCE.tutorialEnemyLevel },
    ],
} as const;

export const TUTORIAL_REWARD = {
    money: BALANCE.tutorialRewardMoney,
    rp: BALANCE.tutorialRewardRp,
    materials: [
        { itemId: 'wood', qty: BALANCE.tutorialRewardWood },
        { itemId: 'twigs', qty: BALANCE.tutorialRewardTwigs },
        { itemId: 'plant_fiber', qty: BALANCE.tutorialRewardPlantFiber },
    ],
} as const;

/**
 * Raised when the plea's "Let's go" starts the tutorial run, and lowered once
 * that run settles its haul (a faint, an escape or the child found:
 * `DungeonScene.settleTutorialReturn`). Still raised when the beach owes the
 * plea again means the run ended without settling, which is a reload or a
 * closed tab: what it found on the floor was never written to the save. The
 * beach then says so once (`story.tutorial.restart.notice`), along with what
 * finishing pays and what a skip does not (owner 2026-12-04).
 */
export const TUTORIAL_RUN_OPEN_FLAG = 'tutorial-run-open';
