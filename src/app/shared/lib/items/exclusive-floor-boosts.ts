/**
 * The exclusive items that change a FLOOR rather than a body (doc 88 §8,
 * EX-6d): `hiddenStairsUp` and `kecleonShopUp`. A floor is built from its
 * seed on every screen of a party, and again on a resume, so what raises its
 * chances cannot be read off one player's bag at the build. It is worked out
 * ONCE, as the run starts, by the run's starter (`FloorBoosts`), held on the
 * run (`DungeonRunService.floorBoosts`) and carried to every member by the
 * run start (`RunStartPayload.floorBoosts`), the way the contents salt is.
 *
 * As in Explorers of Sky, a boost is a yes or no for the team
 * (`TeamMemberHasExclusiveItemEffectActive`): two such items raise the
 * chance once.
 *
 * Pure and deterministic: no RNG draw, no Angular, no save.
 */
import { BALANCE } from '../../config/balance.config';
import type { ExclusiveEffectKind } from '../../config/exclusive-items/exclusive-effects';
import { EXCLUSIVE_ITEMS_BY_ID } from '../../config/exclusive-items/exclusive-item-id';
import { exclusiveItemHelps } from './exclusive-item-helps';

/** What the team's bag raises on every floor of a run. An absent field is "no". */
export interface FloorBoosts {
    /** Hidden Stairs are likelier (`hiddenStairsUp`). */
    readonly hiddenStairs?: true;
    /** Kecleon Shops are likelier (`kecleonShopUp`). */
    readonly kecleonShop?: true;
}

/**
 * What one party member brings to the decision: its leader's species (a
 * party floor stands the leaders alone, and presence in town shows the Town
 * look, not the leader) and the floor items in its bag.
 */
export interface FloorBoostOffer {
    readonly leader: string;
    readonly items: readonly string[];
}

/** No boost: every run but one whose team is helped by one of the nine items. */
export const NO_FLOOR_BOOSTS: FloorBoosts = {};

const BOOST_OF_KIND: Partial<Record<ExclusiveEffectKind, keyof FloorBoosts>> = {
    hiddenStairsUp: 'hiddenStairs',
    kecleonShopUp: 'kecleonShop',
};

/**
 * The floor items among some bag ids, each once and sorted: what a party
 * member tells the starter it carries (`MissionPlanResponse.floorOffer`).
 */
export function floorBoostItems(items: Iterable<string>): string[] {
    return [...new Set(items)].filter(item => boostOf(item) !== undefined).sort();
}

/**
 * The boosts `items` give a team of `species`: an item counts when it helps
 * somebody on the team (doc 88 §2.4). None of the nine is an egg item, so no
 * binding is asked, and in a party anyone's copy counts for everyone (§3).
 */
export function floorBoostsOf(items: Iterable<string>, species: readonly string[]): FloorBoosts {
    const found: { hiddenStairs?: true; kecleonShop?: true } = {};
    for (const item of items) {
        const boost = boostOf(item);
        const row = EXCLUSIVE_ITEMS_BY_ID.get(item);
        if (boost && row && species.some(name => exclusiveItemHelps(row, name))) found[boost] = true;
    }
    return found;
}

/** Whether a run has any boost, so the run start only names them when it does. */
export function hasFloorBoosts(boosts: FloorBoosts): boolean {
    return boosts.hiddenStairs === true || boosts.kecleonShop === true;
}

/** The hidden staircase's chance (0 to 1) on a floor of a run. */
export function hiddenStairsChanceFor(boosted: boolean): number {
    return boosted
        ? BALANCE.hiddenStairsChance * BALANCE.exclusiveItems.hiddenStairsChanceScale
        : BALANCE.hiddenStairsChance;
}

/** A floor's Kecleon Shop chance, a whole percent as EoS keeps it: the raised one rounds down, as EoS's does. */
export function kecleonShopPercentFor(percent: number, boosted: boolean): number {
    return boosted ? Math.floor(percent * BALANCE.exclusiveItems.kecleonShopChanceScale) : percent;
}

/** The boost a floor item gives, or undefined for any other item. */
export function boostOf(item: string): keyof FloorBoosts | undefined {
    const kind = EXCLUSIVE_ITEMS_BY_ID.get(item)?.effect.kind;
    return kind ? BOOST_OF_KIND[kind] : undefined;
}
