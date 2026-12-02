import { BALANCE } from '../../../shared/config/balance.config';
import { getPMDSpecies } from '../../../shared/lib/pokemon-data/pmd-species-adapter';
import { levelForXp, shareXp, xpForLevel, xpYield } from '../../../shared/lib/xp-engine/xp-engine';
import { TUTORIAL_FLOOR, TUTORIAL_REWARD } from './tutorial.config';

/**
 * The profile flag that makes the skip grant pay once. It is also the Poké
 * and RP's receipt (`claimStoryReward`), stamped in the same commit as they
 * land, after everything else. It is NOT the tutorial's own
 * `tutorial-reward-paid`, which the home routing reads as "the rescue was
 * played and paid" (`HomeArrivalService`).
 */
export const TUTORIAL_SKIP_GRANT_FLAG = 'tutorial-skip-grant-paid';

/** Each tutorial floor item's grant id on a skip: the receipt that makes it pay-once. */
export const tutorialSkipItemGrantId = (itemId: string) => `story:act1.tutorial-skip:${itemId}`;

/**
 * What a player carries out of the tutorial floor when they play it through
 * (owner 2026-12-02: "skipping the tutorial must not leave a player weaker").
 * The floor's three items, picked up and not yet used, and the experience
 * its two enemies pay at the authored yield level
 * (`BALANCE.tutorialExperienceLevel`, as `TurnEngine.setExperienceYieldLevel`
 * pays it): the leader lands both blows and takes the full share, the
 * partner takes the half share of each, and each kill is scaled by the level
 * its receiver stands at when it lands, as the engine's payout is.
 *
 * The skip grant tops a skipper up to this (`TutorialSkipGrantService`), and
 * the opening sim starts a "tutorial played" team from it, so the two read
 * one definition.
 */
export interface TutorialHaul {
    starterLevel: number;
    starterXp: number;
    partnerLevel: number;
    partnerXp: number;
    /** The floor's items, one of each, by item id. */
    items: Readonly<Record<string, number>>;
}

/** Total XP a body starting at `level` (with no XP past it) holds after the tutorial's kills. */
export function tutorialExperience(level: number, killer: boolean): number {
    let xp = xpForLevel(level);
    for (const enemy of TUTORIAL_FLOOR.enemies) {
        const species = getPMDSpecies(enemy.species);
        const bst = species ? Object.values(species.baseStats).reduce((sum, v) => sum + v, 0) : 300;
        const total = xpYield(bst, BALANCE.tutorialExperienceLevel, levelForXp(xp));
        xp += Math.max(1, shareXp(total, killer));
    }
    return xp;
}

/** The tutorial floor's items, one of each. */
export function tutorialFloorItems(): Readonly<Record<string, number>> {
    const items: Record<string, number> = {};
    for (const id of TUTORIAL_FLOOR.items) items[id] = (items[id] ?? 0) + 1;
    return items;
}

/**
 * The items a skip is owed, by item id: the floor's items less what the skip
 * already carried off it (`carried`, from the settlement's goods, which
 * include whatever bag the player brought in; absent, nothing was carried),
 * and the thanks reward's materials (`TUTORIAL_REWARD.materials`).
 */
export function tutorialSkipOwedItems(carried?: Readonly<Record<string, number>>): Record<string, number> {
    const owed: Record<string, number> = {};
    for (const [itemId, qty] of Object.entries(tutorialFloorItems())) {
        const left = qty - Math.max(0, carried?.[itemId] ?? 0);
        if (left > 0) owed[itemId] = left;
    }
    for (const material of TUTORIAL_REWARD.materials) owed[material.itemId] = (owed[material.itemId] ?? 0) + material.qty;
    return owed;
}

export function tutorialHaul(): TutorialHaul {
    const starterXp = tutorialExperience(BALANCE.starterLevel, true);
    const partnerXp = tutorialExperience(BALANCE.starterLevel, false);
    return {
        starterLevel: levelForXp(starterXp),
        starterXp,
        partnerLevel: levelForXp(partnerXp),
        partnerXp,
        items: tutorialFloorItems(),
    };
}
