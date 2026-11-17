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
}

/** One thing that happened at the roll, for the line the scene says. */
export interface GardenEvent {
    /** Boundary on which it happened, also preserved during offline catch-up. */
    dayKey?: string;
    kind: 'grew' | 'bloomed' | 'wilted' | 'died' | 'seeded';
    instanceId: string;
    species: FlowerSpecies;
    /** The colour a `bloomed` or `seeded` event concerns. */
    colour?: FlowerColour;
    stage?: FlowerStage;
    cell?: Cell;
}
