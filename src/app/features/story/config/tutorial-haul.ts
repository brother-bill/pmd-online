import { BALANCE } from '../../../shared/config/balance.config';
import { levelForXp, xpForLevel, xpYield } from '../../../shared/lib/xp-engine/xp-engine';
import { TUTORIAL_FLOOR } from './tutorial.config';

/**
 * What a player carries out of the tutorial floor when they play it through.
 * The floor's three items, picked up and not yet used, and the experience
 * its two enemies pay at the authored yield level
 * (`BALANCE.tutorialExperienceLevel`, as `TurnEngine.setExperienceYieldLevel`
 * pays it) and the tutorial's share of EoS's award
 * (`BALANCE.eosExpLadderScale`): the leader and the partner each take the whole award of both
 * kills (EoS's share rule), converted at the total each holds when it lands,
 * as the engine's payout is.
 *
 * The opening sim starts a "tutorial played" team from it. A skip is NOT
 * topped up to it (owner 2026-12-04: a skip keeps only what it carried off
 * the floor, and the completion reward is not granted).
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
export function tutorialExperience(level: number): number {
    let xp = xpForLevel(level);
    for (const enemy of TUTORIAL_FLOOR.enemies) {
        xp += xpYield(enemy.species, BALANCE.tutorialExperienceLevel, xp, BALANCE.eosExpLadderScale);
    }
    return xp;
}

/** The tutorial floor's items, one of each. */
export function tutorialFloorItems(): Readonly<Record<string, number>> {
    const items: Record<string, number> = {};
    for (const id of TUTORIAL_FLOOR.items) items[id] = (items[id] ?? 0) + 1;
    return items;
}

export function tutorialHaul(): TutorialHaul {
    const starterXp = tutorialExperience(BALANCE.starterLevel);
    const partnerXp = tutorialExperience(BALANCE.starterLevel);
    return {
        starterLevel: levelForXp(starterXp),
        starterXp,
        partnerLevel: levelForXp(partnerXp),
        partnerXp,
        items: tutorialFloorItems(),
    };
}
