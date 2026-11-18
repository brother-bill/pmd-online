import { BALANCE } from '../../config/balance.config';
import { FLOWER_SPECIES_DEFS, LUCKY_CHARM_ITEM_ID, isFlowerSpecies, isGenotype, lociOf } from '../../config/flower-genetics';
import type { FlowerSpecies } from '../../config/flower-genetics';
import type { GardenSeedBag, GardenTendMark, PmdGardenRecord } from '../../types/records/garden';
import { isRecord } from '../util/is-record';
import { clamp } from '../util/clamp';

/**
 * Garden v2: who and what TENDS a flower (doc 31 §2.4) — a pure module.
 *
 * The roll in `garden.ts` asks this file one question per breeding attempt:
 * "how much better than the base chance is tonight, for this flower?" The
 * answer is a sum of small, legible parts, each one a thing the player did or
 * chose:
 *
 *  - the **can** it was watered with (`BALANCE.gardenV2.wateringCans`),
 *  - the **friends** who watered it (a visitor's water, applied by the owner),
 *  - the **Bug-type residents** pollinating,
 *  - the **season**,
 *  - a **Lucky Charm** in the bag.
 *
 * capped at `breedChanceCap` so no stack of them makes breeding a certainty.
 * Nothing here draws a random number; the roll's own seeded streams do that.
 *
 * It also owns the v2 half of the garden RECORD (tend marks, the radiant
 * Ledger, seed bags) and its clamp, because those fields come out of a save
 * written by any build, and a save is exactly as untrusted as a peer.
 */

// ─── watering cans ───

export type WateringCanRow = (typeof BALANCE.gardenV2.wateringCans)[number];

/**
 * The best can in a bag, as its index in `wateringCans` (higher is better),
 * or -1 when the bag holds none. `bag` is the bag's item ids with qty > 0.
 */
export function bestWateringCan(bag: Iterable<string>): number {
    const held = new Set(bag);
    let best = -1;
    BALANCE.gardenV2.wateringCans.forEach((can, index) => {
        if (held.has(can.itemId)) best = index;
    });
    return best;
}

/** A can's row by index, or undefined for -1 or a stale index from a save. */
export function wateringCanAt(index: number | undefined): WateringCanRow | undefined {
    return index === undefined ? undefined : BALANCE.gardenV2.wateringCans[index];
}

/** Is this item one of the cans? (A shop or the wiring ticket's question.) */
export function isWateringCan(itemId: string): boolean {
    return BALANCE.gardenV2.wateringCans.some(can => can.itemId === itemId);
}

// ─── seasons ───

export type GardenSeason = keyof typeof BALANCE.gardenV2.seasons;

export const GARDEN_SEASONS = Object.keys(BALANCE.gardenV2.seasons) as GardenSeason[];

/**
 * The season of a garden day key, by its month. An unparseable key reads as
 * no season at all (undefined), which every caller treats as "no modifier".
 */
export function gardenSeason(dayKey: string): GardenSeason | undefined {
    const month = /^\d{4}-(\d{2})-\d{2}$/.exec(dayKey)?.[1];
    if (!month) return undefined;
    const value = Number(month);
    return GARDEN_SEASONS.find(season =>
        (BALANCE.gardenV2.seasons[season].months as readonly number[]).includes(value),
    );
}

/** One season's modifiers, or the neutral row. */
export function seasonModifiers(dayKey: string): { breedBonus: number; weedFactor: number; cloverFactor: number } {
    const season = gardenSeason(dayKey);
    return season ? BALANCE.gardenV2.seasons[season] : { breedBonus: 0, weedFactor: 1, cloverFactor: 1 };
}

// ─── residents who help ───

/** A resident as the garden reads it: its roster species and its types. */
export interface GardenResident {
    species: string;
    types: readonly string[];
}

/** What the residents do for the garden each night. */
export interface GardenHelpers {
    /** Thirsty flowers the Grass-type residents water a night. */
    waters: number;
    /** The species of the residents doing the watering, in order, for the `helped` line. */
    waterers: string[];
    /** Added to every breed and clone roll (Bug-type pollinators). */
    breedBonus: number;
    /** A Combee-line resident lives here: Honey beside a full bed. */
    honey: boolean;
}

export const NO_HELPERS: GardenHelpers = { waters: 0, waterers: [], breedBonus: 0, honey: false };

/**
 * The residents' help, in character for Mystery Dungeon: a Grass-type tends
 * a thirsty bed, a Bug-type carries pollen, a Combee makes honey. A resident
 * that is both Grass and Bug does both. Sorted by species first, so the
 * order residents were assigned in never changes who waters what.
 */
export function gardenHelpers(residents: readonly GardenResident[]): GardenHelpers {
    const rules = BALANCE.gardenV2.helpers;
    const sorted = [...residents].sort((a, b) => a.species.localeCompare(b.species));
    const grass = sorted.filter(r => r.types.includes('Grass')).slice(0, rules.grassMax);
    const bugs = sorted.filter(r => r.types.includes('Bug')).slice(0, rules.bugMax);
    const honeySpecies = rules.honeySpecies as readonly string[];
    return {
        waters: grass.length * rules.grassWatersEach,
        waterers: grass.flatMap(r => Array.from({ length: rules.grassWatersEach }, () => r.species)),
        breedBonus: bugs.length * rules.bugBreedBonus,
        honey: sorted.some(r => honeySpecies.includes(r.species.toLowerCase())),
    };
}

// ─── the Lucky Charm ───

/**
 * Does the bag hold a Lucky Charm? `bag` is the bag's item ids with qty > 0,
 * as for `bestWateringCan`. The roll's caller reads the bag and passes the
 * answer as `GardenRollOptions.luckyCharm`.
 */
export function carriesLuckyCharm(bag: Iterable<string>): boolean {
    for (const id of bag) if (id === LUCKY_CHARM_ITEM_ID) return true;
    return false;
}

/**
 * What a carried Lucky Charm adds to every breed and clone roll tonight:
 * `luckyCharmBreedBonus`, or nothing without one. A second charm adds
 * nothing more. The roll adds it beside the residents and the season, and
 * `breedChance` holds the sum under `breedChanceCap`.
 */
export function luckyCharmBonus(carried: boolean): number {
    return carried ? BALANCE.gardenV2.luckyCharmBreedBonus : 0;
}

// ─── the breed chance ───

/**
 * Tonight's bonus from one flower's own tend mark: its can and its visitors.
 * Only a mark for `day` (the day that is ending) counts.
 */
export function tendBonus(mark: GardenTendMark | undefined, day: string): number {
    if (!mark || mark.day !== day) return 0;
    const can = wateringCanAt(mark.can)?.breedBonus ?? 0;
    const visitors = Math.min(mark.visitors?.length ?? 0, BALANCE.gardenV2.visitorBonusMax);
    return can + visitors * BALANCE.gardenV2.visitorBreedBonus;
}

/**
 * The chance a breeding attempt succeeds: the base (`flowerBreedChance` or
 * `flowerCloneChance`) plus every bonus, held to `[0, breedChanceCap]`. A
 * base already above the cap is kept as it is: v2 never makes D4's own
 * numbers worse.
 */
export function breedChance(base: number, bonus: number): number {
    if (bonus === 0) return base;
    return clamp(base + bonus, 0, Math.max(base, BALANCE.gardenV2.breedChanceCap));
}

/**
 * Can this bloom start the radiant chain tonight? It carries its species'
 * hybrid genotype (`222`, a species that has a hybrid at all) and it was
 * watered with a radiant can on `day`.
 */
export function startsRadiantChain(
    species: FlowerSpecies,
    genes: string,
    mark: GardenTendMark | undefined,
    day: string,
): boolean {
    if (lociOf(genes) !== '222' || FLOWER_SPECIES_DEFS[species].hybrids.length === 0) return false;
    return !!mark && mark.day === day && wateringCanAt(mark.can)?.radiant === true;
}

// ─── the v2 record ───

/** A tend mark as stored, or undefined. Visitors are bounded and de-duplicated. */
function sanitizeTendMark(value: unknown): GardenTendMark | undefined {
    if (!isRecord(value)) return undefined;
    const day = value['day'];
    if (typeof day !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(day)) return undefined;
    const out: GardenTendMark = { day };
    const can = value['can'];
    if (typeof can === 'number' && Number.isInteger(can) && wateringCanAt(can)) out.can = can;
    const visitors = value['visitors'];
    if (Array.isArray(visitors)) {
        const ids = [...new Set(visitors.filter((v): v is string => typeof v === 'string' && v.length > 0 && v.length <= 64))]
            .slice(0, 8);
        if (ids.length) out.visitors = ids;
    }
    if (value['composted'] === true) out.composted = true;
    return out;
}

/** A seed bag as stored, or undefined: a known species and a well-formed genotype. */
export function sanitizeSeedBag(value: unknown): GardenSeedBag | undefined {
    if (!isRecord(value)) return undefined;
    const species = value['species'];
    const genes = value['genes'];
    if (!isFlowerSpecies(species) || !isGenotype(genes)) return undefined;
    return { species, genes };
}

/**
 * The garden record with its v2 fields clamped, and the SAME object when
 * nothing needed clamping. D4's fields pass through untouched (they have
 * their own readers); a save from before v2 has none of these fields and
 * comes back as it was, which is the whole migration: nothing to bump.
 */
export function sanitizeGardenRecord(rec: PmdGardenRecord): PmdGardenRecord {
    let changed = false;
    const out: PmdGardenRecord = { ...rec };

    if (rec.radiant !== undefined) {
        const radiant: Record<string, string> = {};
        if (isRecord(rec.radiant)) {
            for (const [species, day] of Object.entries(rec.radiant)) {
                if (isFlowerSpecies(species) && typeof day === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(day)) {
                    radiant[species] = day;
                }
            }
        }
        if (!isRecord(rec.radiant) || Object.keys(radiant).length !== Object.keys(rec.radiant).length) {
            out.radiant = radiant;
            changed = true;
        }
    }

    if (rec.tended !== undefined) {
        const tended: Record<string, GardenTendMark> = {};
        let dirty = !isRecord(rec.tended);
        if (isRecord(rec.tended)) {
            for (const [id, mark] of Object.entries(rec.tended)) {
                const clean = sanitizeTendMark(mark);
                if (clean && id.length <= 128) tended[id] = clean;
                if (!clean || JSON.stringify(clean) !== JSON.stringify(mark)) dirty = true;
            }
        }
        if (dirty) {
            out.tended = tended;
            changed = true;
        }
    }

    if (rec.seedBags !== undefined) {
        const bags = Array.isArray(rec.seedBags)
            ? rec.seedBags.map(sanitizeSeedBag).filter((bag): bag is GardenSeedBag => !!bag)
                .slice(0, BALANCE.gardenV2.seedBagCap)
            : [];
        if (!Array.isArray(rec.seedBags) || bags.length !== rec.seedBags.length) {
            out.seedBags = bags;
            changed = true;
        }
    }

    return changed ? out : rec;
}

/**
 * Drop every tend mark from before `day` (the pointer after a roll). A mark
 * is for one night; once that night has rolled it has done its job, and
 * keeping it would let tomorrow's roll read yesterday's can.
 */
export function pruneTendMarks(
    tended: Readonly<Record<string, GardenTendMark>> | undefined,
    day: string,
): Record<string, GardenTendMark> | undefined {
    if (!tended) return undefined;
    const kept = Object.entries(tended).filter(([, mark]) => mark.day >= day);
    if (kept.length === Object.keys(tended).length) return tended as Record<string, GardenTendMark>;
    return Object.fromEntries(kept);
}

/**
 * One flower's tend mark for `day`, updated by `change`. A mark from an older
 * day is replaced, never merged: last week's visitors do not count tonight.
 */
export function withTendMark(
    tended: Readonly<Record<string, GardenTendMark>> | undefined,
    instanceId: string,
    day: string,
    change: (mark: GardenTendMark) => GardenTendMark,
): Record<string, GardenTendMark> {
    const current = tended?.[instanceId];
    const base: GardenTendMark = current && current.day === day ? current : { day };
    return { ...(tended ?? {}), [instanceId]: change(base) };
}
