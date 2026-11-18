import type { FlowerColour, FlowerSpecies, FlowerStage } from '../../config/flower-genetics';
import type { Cell, RoomLayout } from '../../lib/home-layout/placement';

/**
 * The garden's row in `pmdTownRecords.home` — the `garden` sub-object D4 was
 * told to add (and which `database.schema.ts` already anticipated when it
 * made `home` free-form, so there is no RxDB version bump here).
 *
 * `firstBloom` is the Ledger itself: `"<species>:<colour>"` → the garden day
 * key it first bloomed on, which is the fish record's shape (one entry per
 * thing, stamped when it happened) and for the same reason — a count would
 * turn a collection into a grind.
 */
export interface PmdGardenRecord {
    /** Write-ahead result: replay verbatim if the client closed mid-save. */
    pendingRoll?: {
        rooms: RoomLayout[];
        dayKey: string;
        events: GardenEvent[];
        rainDays: string[];
        seed: number;
    };
    /**
     * The garden's day pointer: the day the last roll brought it to. Ahead of
     * the calendar only in legacy saves or after a clock correction.
     */
    rolledDay?: string;
    /**
     * This plot's breeding seed. Minted once by the service and stored, so
     * the day roll is reproducible across reloads without being predictable
     * across players (doc 31 §2.1: "seeded on plot seed + day key").
     */
    seed?: number;
    /** `species:colour` → first-bloom day key. The Ledger. */
    firstBloom: Record<string, string>;
    /** Species whose full set is complete — the Wild rows in Wares. */
    wild: string[];
    /**
     * v2: species → the garden day its first RADIANT flower bloomed. Kept
     * apart from `firstBloom` because radiant is a trait, not a colour: the
     * colour set a Wild row needs is unchanged by it.
     */
    radiant?: Record<string, string>;
    /**
     * v2: what tended each flower on ONE garden day, by instance id: the can
     * it was watered with, the visitors who watered it and whether it took
     * Compost. Owner-local (never on the wire, never in the snapshot); the
     * roll reads a mark on the day it ends and the service drops marks older
     * than the pointer.
     */
    tended?: Record<string, GardenTendMark>;
    /** v2: seeds dug up or gifted, genes kept, waiting to be planted. */
    seedBags?: GardenSeedBag[];
}

/** What tended one flower on one day (`PmdGardenRecord.tended`). */
export interface GardenTendMark {
    /** The garden day these marks are for. */
    day: string;
    /** Index of the best can it was watered with that day (`BALANCE.gardenV2.wateringCans`). */
    can?: number;
    /** Distinct visitors who watered it that day. */
    visitors?: string[];
    /** It took Compost that day (one a flower a day). */
    composted?: boolean;
}

/** One seed bag: a species and a genotype (radiant mark included), nothing else. */
export interface GardenSeedBag {
    species: FlowerSpecies;
    genes: string;
}

/** One thing that happened at the roll, for the line the scene says. */
export interface GardenEvent {
    /** Boundary on which it happened, also preserved during offline catch-up. */
    dayKey?: string;
    /**
     * D4's five, plus v2's: `helped` (a resident watered it), `weeds` (a
     * neglected flower sprouted a weed patch beside it, at `cell`) and
     * `honey` (a Combee left Honey beside a full bed; `species` is a bloom
     * of that bed). The scene narrates the kinds it knows and skips the rest.
     */
    kind: 'grew' | 'bloomed' | 'wilted' | 'died' | 'seeded' | 'helped' | 'weeds' | 'honey';
    instanceId: string;
    species: FlowerSpecies;
    /** The colour a `bloomed` or `seeded` event concerns. */
    colour?: FlowerColour;
    stage?: FlowerStage;
    cell?: Cell;
    /** v2: the flower is radiant (a `bloomed` or `seeded` event). */
    radiant?: boolean;
    /** v2 `helped`: the resident's roster species. */
    by?: string;
    /** v2 `honey`: the room it was left in. */
    roomId?: string;
    /** v2 `weeds`: the patch is a clover patch (`weeds_clover`). */
    clover?: boolean;
}
