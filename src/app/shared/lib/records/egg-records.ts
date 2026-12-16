/**
 * Eggs' save record (doc 91 §8): `PmdTownRecords.eggs`, read through
 * `eggRecordOf`.
 *
 * One entry per Egg the player has received. At most one is `waiting` (EoS:
 * one Egg at a time, §3.4), in the bag, where dungeon steps count, or in the
 * Eggs tab of Kangaskhan's storage (`place: 'storage'`). A `hatched` entry is
 * written at the hatch (EG-6). One that brought an egg item stays as that
 * item's binding to its Pokémon (`{ rosterId, itemId }`, §6); one without an
 * item is dropped by the hatch once its roster entry has landed.
 *
 * **The bag and the record must agree.** A waiting Egg in the bag is also an
 * `egg` row in the bag (or in a parked run's bag, which is the bag a run
 * carried). Nothing makes the two writes one, so the reader settles them, by
 * one rule: the item is the truth about WHERE an Egg is.
 * - A waiting Egg whose record says `bag` with no `egg` item carried is LOST
 *   (doc 91 §2.4, the owner's Q1 answer B: a team collapse's cut takes a
 *   carried Egg like any item). It is left out, so the one-Egg rule no
 *   longer holds the place and the next Egg notice can pay out. A frozen
 *   run's bag still carries it, so an Egg waiting on a rescue stays whole.
 * - A waiting Egg whose record says `storage` while an `egg` item is carried
 *   is in the bag: the write that moved it there landed and the one that
 *   said so did not.
 * - An `egg` item with no waiting record is nothing (an inert copy).
 * The reader never writes. The next write through the egg service stores
 * what it read, so a lost Egg is gone from the save at the next egg write.
 *
 * Read defensively: `townRecords` is `z.unknown()` in the save contract, so
 * nothing upstream has checked this shape.
 */
import { BALANCE } from '../../config/balance.config';
import { isRecord } from '../util/is-record';

/** Where a waiting Egg is kept: walked in the bag, or in storage's Eggs tab. */
export type EggPlace = 'bag' | 'storage';

export type EggState = 'waiting' | 'hatched';

/** One Egg, as stored (doc 91 §8's table). */
export interface PmdEgg {
    /** The grant id, `mission:<id>:egg` (doc 91 §3.1). */
    id: string;
    /** Fixed at turn-in (§3.2): the base form drawn from the notice's floor. */
    species: string;
    /** Fixed at turn-in (§3.3): odd floor male, even female; null = genderless. */
    gender: 'M' | 'F' | null;
    /** The notice's `targetFloor`, which set the gender. */
    floor: number;
    /**
     * The server's instant it arrived, epoch ms, or null while the clock was
     * untrusted (§2.1): stamped at the first trusted read.
     */
    receivedAt: number | null;
    /** Where it waits. A hatched Egg keeps the place it hatched from. */
    place: EggPlace;
    /** Dungeon steps walked in the bag, 0 up to `BALANCE.eggs.hatchSteps`. */
    steps: number;
    state: EggState;
    /** Written at the hatch (EG-6); null while waiting. */
    rosterId: string | null;
    /** The egg item it hatched with (§6); null without one, or while waiting. */
    itemId: string | null;
    /** Epoch ms of the hatch; null while waiting. */
    hatchedAt: number | null;
    /**
     * The egg item (`itemId`) has been handed over: its grant is in the
     * grant ledger (EG-6). Absent until then, which is also how a binding
     * whose item has no registry row yet (EG-7) waits for one.
     */
    itemGiven?: true;
}

export interface PmdEggsRecord {
    /** This record's own version. */
    v: 1;
    /** At most one `waiting`; then hatched bindings, in the order received. */
    eggs: PmdEgg[];
}

/** An Egg as the notice gives it (EG-4); the rest is filled in on arrival. */
export type NewEgg = Pick<PmdEgg, 'id' | 'species' | 'gender' | 'floor'>;

/**
 * Bounds on what a stored record can hold, so a corrupt or hostile blob
 * cannot grow every read without limit. Far above any real save; not tuning
 * numbers.
 */
const MAX_EGGS = 512;
const MAX_ID_LENGTH = 128;
const MAX_SPECIES_LENGTH = 64;

export function emptyEggsRecord(): PmdEggsRecord {
    return { v: 1, eggs: [] };
}

function boundedString(value: unknown, max: number): string | null {
    return typeof value === 'string' && value.length > 0 && value.length <= max ? value : null;
}

function instant(value: unknown): number | null {
    return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? Math.floor(value) : null;
}

function stepsOf(value: unknown): number {
    if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) return 0;
    return Math.min(Math.floor(value), BALANCE.eggs.hatchSteps);
}

/** One stored entry, or null when it is not an Egg this build can read. */
function eggOf(raw: unknown): PmdEgg | null {
    if (!isRecord(raw)) return null;
    const id = boundedString(raw['id'], MAX_ID_LENGTH);
    const species = boundedString(raw['species'], MAX_SPECIES_LENGTH);
    const floor = raw['floor'];
    if (!id || !species) return null;
    if (typeof floor !== 'number' || !Number.isInteger(floor) || floor < 1) return null;
    const state: EggState = raw['state'] === 'hatched' ? 'hatched' : 'waiting';
    const rosterId = boundedString(raw['rosterId'], MAX_ID_LENGTH);
    // A hatch without the Pokémon it hatched into is not a hatch: nothing
    // reads such a row, and keeping it as `waiting` would hatch it twice.
    if (state === 'hatched' && !rosterId) return null;
    const gender = raw['gender'] === 'M' || raw['gender'] === 'F' ? raw['gender'] : null;
    const hatched = state === 'hatched';
    return {
        id,
        species,
        gender,
        floor,
        receivedAt: instant(raw['receivedAt']),
        place: raw['place'] === 'storage' ? 'storage' : 'bag',
        steps: stepsOf(raw['steps']),
        state,
        rosterId: hatched ? rosterId : null,
        itemId: hatched ? boundedString(raw['itemId'], MAX_ID_LENGTH) : null,
        hatchedAt: hatched ? instant(raw['hatchedAt']) : null,
        ...(hatched && raw['itemGiven'] === true ? { itemGiven: true as const } : {}),
    };
}

/**
 * The record as stored, settled against the bag (see the file doc).
 * `eggCarried`: an `egg` item is in the bag, or in a parked run's bag.
 *
 * Malformed entries are dropped, and so is a second entry with an id already
 * read. Only the first waiting Egg is kept, since a player holds one.
 */
export function eggRecordOf(raw: unknown, eggCarried: boolean): PmdEggsRecord {
    if (!isRecord(raw) || !Array.isArray(raw['eggs'])) return emptyEggsRecord();
    const seen = new Set<string>();
    const eggs: PmdEgg[] = [];
    let waiting = false;
    for (const entry of raw['eggs'].slice(0, MAX_EGGS)) {
        const egg = eggOf(entry);
        if (!egg || seen.has(egg.id)) continue;
        seen.add(egg.id);
        if (egg.state === 'waiting') {
            if (waiting) continue;
            if (egg.place === 'bag' && !eggCarried) continue;
            waiting = true;
            eggs.push(eggCarried ? { ...egg, place: 'bag' } : egg);
            continue;
        }
        eggs.push(egg);
    }
    return { v: 1, eggs };
}

/** The one waiting Egg, or null. */
export function waitingEgg(record: PmdEggsRecord): PmdEgg | null {
    return record.eggs.find(egg => egg.state === 'waiting') ?? null;
}

/** Why a new Egg was not added. */
export type EggRefusal = 'holding' | 'duplicate';

/**
 * The record with `egg` waiting in `place`, arrived at `receivedAt` (null on
 * an untrusted clock). Refused when an Egg is already waiting (one at a time)
 * or this id was received before (a grant cannot pay twice).
 */
export function withNewEgg(
    record: PmdEggsRecord,
    egg: NewEgg,
    place: EggPlace,
    receivedAt: number | null,
): PmdEggsRecord | EggRefusal {
    if (record.eggs.some(held => held.id === egg.id)) return 'duplicate';
    if (waitingEgg(record)) return 'holding';
    const fresh: PmdEgg = {
        id: egg.id,
        species: egg.species,
        gender: egg.gender,
        floor: egg.floor,
        receivedAt,
        place,
        steps: 0,
        state: 'waiting',
        rosterId: null,
        itemId: null,
        hatchedAt: null,
    };
    return { v: 1, eggs: [fresh, ...record.eggs] };
}

/** The record with the waiting Egg changed by `change`; the same object with none. */
function withWaiting(record: PmdEggsRecord, change: (egg: PmdEgg) => PmdEgg): PmdEggsRecord {
    const egg = waitingEgg(record);
    if (!egg) return record;
    const next = change(egg);
    if (next === egg) return record;
    return { v: 1, eggs: record.eggs.map(held => (held === egg ? next : held)) };
}

/** The waiting Egg moved to `place`; the same object when it is there already. */
export function withEggPlace(record: PmdEggsRecord, place: EggPlace): PmdEggsRecord {
    return withWaiting(record, egg => (egg.place === place ? egg : { ...egg, place }));
}

/**
 * The waiting Egg's arrival stamped at `now` (the server's trusted instant),
 * when it has none yet. The same object otherwise.
 */
export function withArrivalStamped(record: PmdEggsRecord, now: number): PmdEggsRecord {
    return withWaiting(record, egg => (egg.receivedAt === null ? { ...egg, receivedAt: Math.floor(now) } : egg));
}

/**
 * `steps` more dungeon steps on the waiting Egg named `id`, kept at or under
 * `BALANCE.eggs.hatchSteps`. Only an Egg in the bag is walked (§2.2); any
 * other case is the same object.
 */
export function withEggSteps(record: PmdEggsRecord, id: string, steps: number): PmdEggsRecord {
    if (!Number.isFinite(steps) || steps <= 0) return record;
    return withWaiting(record, egg => {
        if (egg.id !== id || egg.place !== 'bag') return egg;
        const walked = Math.min(egg.steps + Math.floor(steps), BALANCE.eggs.hatchSteps);
        return walked === egg.steps ? egg : { ...egg, steps: walked };
    });
}

/** What the hatch writes on its Egg (doc 91 §8): the Pokémon it became and the item it brought. */
export interface EggHatch {
    rosterId: string;
    itemId: string | null;
    hatchedAt: number;
}

/**
 * The record after the waiting Egg named `id` hatched (doc 91 §8). With an
 * egg item it stays, `hatched`, as that item's binding to its Pokémon (§6);
 * without one it is dropped, since its roster entry has landed (the hatch
 * writes the roster first). The same object when no such Egg waits.
 */
export function withEggHatched(record: PmdEggsRecord, id: string, hatch: EggHatch): PmdEggsRecord {
    const egg = waitingEgg(record);
    if (!egg || egg.id !== id) return record;
    if (!hatch.itemId) return { v: 1, eggs: record.eggs.filter(held => held !== egg) };
    const hatched: PmdEgg = {
        ...egg,
        state: 'hatched',
        rosterId: hatch.rosterId,
        itemId: hatch.itemId,
        hatchedAt: Math.floor(hatch.hatchedAt),
    };
    return { v: 1, eggs: record.eggs.map(held => (held === egg ? hatched : held)) };
}

/** The hatched Eggs that bind an egg item to their Pokémon (doc 91 §6). */
export function eggBindings(record: PmdEggsRecord): PmdEgg[] {
    return record.eggs.filter(egg => egg.state === 'hatched' && egg.itemId !== null);
}

/** The hatched Egg `id`'s item marked handed over; the same object when it was, or there is none. */
export function withEggItemGiven(record: PmdEggsRecord, id: string): PmdEggsRecord {
    const egg = record.eggs.find(held => held.id === id && held.state === 'hatched' && held.itemId !== null);
    if (!egg || egg.itemGiven) return record;
    return { v: 1, eggs: record.eggs.map(held => (held === egg ? { ...egg, itemGiven: true as const } : held)) };
}
