import { BALANCE } from '../../../shared/config/balance.config';
import { getPMDSpecies } from '../../../shared/lib/pokemon-data/pmd-species-adapter';
import { levelForXp, shareXp, xpForLevel, xpYield } from '../../../shared/lib/xp-engine/xp-engine';
import { TUTORIAL_FLOOR } from './tutorial.config';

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

export function tutorialHaul(_starter?: string, _partner?: string): TutorialHaul {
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
