import { BALANCE } from '../../config/balance.config';
import {
    FLOWER_SPECIES_DEFS,
    LUCKY_CLOVER_ITEM_ID,
    WEEDS_CLOVER_FURNITURE_ID,
    WEED_FIBER_ITEM_ID,
    bloomItemId,
    isFlowerSpecies,
    isGenotype,
    isWeedsRow,
} from '../../config/flower-genetics';
import type { FlowerSpecies, FlowerStage } from '../../config/flower-genetics';
import { getFurnitureDef } from '../../config/furniture-registry';
import { chebyshev } from '../grid/grid-util';
import { footprintCells, validatePlacement } from '../home-layout/placement';
import type { Cell, PlacedItem, PlacementReason, RoomLayout } from '../home-layout/placement';
import type { GardenSeedBag } from '../../types/records/garden';
import { asCrop, asFlower } from './garden';
import type { FlowerState } from './garden';
import { anchoredPlantedAt, compostBoostMs, growMsFor, isGrowingStage, settleGrowthFields, withBoost } from './garden-growth';

/**
 * Garden v2: the things a player DOES to a flower besides watering it (doc
 * 31 §2.4) — a pure module, like `garden.ts`.
 *
 * Every function takes rooms and returns new rooms plus what the player gets,
 * or a refusal with a reason the scene can say out loud. None of them checks
 * the bag or writes anything: that is `GardenService`'s job, so the rules can
 * be walked here day by day without a database.
 *
 * ## Moving a flower (owner, 2026-11-18)
 *
 * **With a Shovel, a flower is dug up whole**: genes, stage, water stamp and
 * birth day all go with it (`transplantFlower`), so a hybrid you bred is not
 * lost by rearranging the yard. A seed can instead go into a **seed bag**
 * (`bagSeedling`), which keeps the genes off the yard entirely, for planting
 * later or for gifting.
 *
 * **Without a Shovel, the only thing to do with a flower is pick it**: a
 * bloom becomes a `bloom_<colour>` item and the plant drops back to the start
 * of a bud (`BALANCE.gardenV2.pickRegrowStage`), a stem that opens again
 * after the last third of its growing time (#4607). Picking never removes the plant, so a decoration is never
 * destroyed by a key press. Removing a plant entirely is still the editor's
 * Store, which returns the bed as a fresh shop bed (its genes are lost — the
 * Shovel is how you keep them).
 */

// ─── reach (watering can tiers) ───

/**
 * Every flower and crop bed a can with `reach` waters when aimed at
 * `instanceId`: the target first, then everything whose footprint is within
 * `reach` cells (Chebyshev) of the target's, in instance-id order. Reach 0 is
 * the target alone, which is D4's can.
 */
export function wateringTargets(room: RoomLayout, instanceId: string, reach: number): PlacedItem[] {
    const target = room.placed.find(item => item.instanceId === instanceId);
    if (!target || !(asFlower(target) ?? asCrop(target))) return [];
    if (reach <= 0) return [target];
    const targetDef = getFurnitureDef(target.furnitureId);
    if (!targetDef) return [target];
    const targetCells = footprintCells(targetDef, target);
    const near = room.placed
        .filter(item => item.instanceId !== instanceId && !!(asFlower(item) ?? asCrop(item)))
        .filter(item => {
            const def = getFurnitureDef(item.furnitureId);
            if (!def) return false;
            const cells = footprintCells(def, item);
            return targetCells.some(a => cells.some(b => chebyshev(a, b) <= reach));
        })
        .sort((a, b) => a.instanceId.localeCompare(b.instanceId));
    return [target, ...near];
}

// ─── the Shovel ───

export type TransplantRefusal = 'not-a-flower' | PlacementReason;

export type TransplantResult =
    | { ok: true; rooms: RoomLayout[] }
    | { ok: false; reason: TransplantRefusal };

/**
 * Dig a flower up and set it down at `to` in `toRoomId` (the same room or
 * another), keeping its WHOLE state and its instance id, so tonight's tend
 * marks and the Ledger never see a different flower. Where it may go is the
 * editor's own rule (`validatePlacement`), so a shovel can never put a bed
 * somewhere the editor would refuse.
 *
 * `bucketCount` is how many pieces the target room's slot bucket already
 * holds (the editor's `placedInBucket`); a move inside one room does not add
 * one.
 */
export function transplantFlower(options: {
    rooms: readonly RoomLayout[];
    fromRoomId: string;
    instanceId: string;
    toRoomId: string;
    to: Cell;
    tier: number;
    bucketCount: number;
    blockedGround?: ReadonlySet<string>;
    coveredGround?: ReadonlySet<string>;
}): TransplantResult {
    const from = options.rooms.find(room => room.id === options.fromRoomId);
    const item = from?.placed.find(p => p.instanceId === options.instanceId);
    const flower = item ? asFlower(item) : undefined;
    if (!from || !item || !flower) return { ok: false, reason: 'not-a-flower' };
    const target = options.rooms.find(room => room.id === options.toRoomId);
    if (!target) return { ok: false, reason: 'out-of-bounds' };

    const sameRoom = target.id === from.id;
    const moved: PlacedItem = { ...item, x: options.to.x, y: options.to.y, state: { ...flower.state } };
    const checked = validatePlacement(
        {
            room: target,
            tier: options.tier,
            placedInBucket: options.bucketCount,
            movingInstanceId: sameRoom ? item.instanceId : undefined,
            blockedGround: options.blockedGround,
            coveredGround: options.coveredGround,
        },
        moved,
    );
    if (!checked.ok) return { ok: false, reason: checked.reason };

    const rooms = options.rooms.map(room => {
        if (sameRoom && room.id === from.id) {
            return { ...room, placed: room.placed.map(p => (p.instanceId === item.instanceId ? moved : p)) };
        }
        if (room.id === from.id) return { ...room, placed: room.placed.filter(p => p.instanceId !== item.instanceId) };
        if (room.id === target.id) return { ...room, placed: [...room.placed, moved] };
        return room;
    });
    return { ok: true, rooms };
}

// ─── picking ───

export type PickResult =
    | { ok: true; room: RoomLayout; itemId: string }
    | { ok: false; reason: 'not-a-flower' | 'not-in-bloom' };

/**
 * Pick a bloom: the bloom becomes `bloom_<colour>`, and the plant stays as a
 * stem at the START of `pickRegrowStage` (#4607): `plantedAt` re-anchored at
 * `nowMs` so growth stands on that rung's threshold, and the boost spent, so
 * it opens again after the last third of its growing time. With no trusted
 * instant (`nowMs` null) the anchor is dropped and the first trusted settle
 * sets it, on the same rung. Only an open, healthy bloom can be picked; a
 * wilted one has nothing left worth a vase. The water stamp is kept (it drank
 * today, and that is still true).
 */
export function pickBloom(room: RoomLayout, instanceId: string, nowMs: number | null = null): PickResult {
    const index = room.placed.findIndex(item => item.instanceId === instanceId);
    const flower = index >= 0 ? asFlower(room.placed[index]) : undefined;
    if (!flower) return { ok: false, reason: 'not-a-flower' };
    if (flower.state.stage !== 'bloom') return { ok: false, reason: 'not-in-bloom' };
    const stage = BALANCE.gardenV2.pickRegrowStage;
    const { plantedAt: _was, boostMs: _spent, ...kept } = flower.state;
    const state: FlowerState = { ...kept, stage };
    if (nowMs !== null) state.plantedAt = anchoredPlantedAt(stage, nowMs, growMsFor(flower.item.furnitureId));
    const placed = room.placed.map((item, at) => (at === index ? { ...item, state } : item));
    return { ok: true, room: { ...room, placed }, itemId: bloomItemId(flower.colour) };
}

// ─── compost ───

export type CompostResult =
    | { ok: true; room: RoomLayout; stage: FlowerStage }
    | { ok: false; reason: 'not-a-flower' | 'nothing-to-speed' };

/**
 * Compost a seed, sprout or bud (#4607): `compostBoostHours` of growth taken
 * off at `nowMs`, within the boost's bound, and the bed settled there, so a
 * bud that close to opening opens now. A bloom has nowhere to grow and a wilt
 * needs WATER, not food, so both refuse; so does a bed that cannot take the
 * boost (no trusted instant, `nowMs` null, or no `plantedAt` yet, which only
 * an untrusted clock leaves). One a flower a day is the service's rule (the
 * tend mark). Compost does not water: the bed still drinks on its own day.
 */
export function compostFlower(room: RoomLayout, instanceId: string, nowMs: number | null = null): CompostResult {
    const index = room.placed.findIndex(item => item.instanceId === instanceId);
    const flower = index >= 0 ? asFlower(room.placed[index]) : undefined;
    if (!flower) return { ok: false, reason: 'not-a-flower' };
    if (!isGrowingStage(flower.state.stage) || nowMs === null) return { ok: false, reason: 'nothing-to-speed' };
    const growMs = growMsFor(flower.item.furnitureId);
    const boosted = withBoost(flower.state, compostBoostMs(), nowMs, growMs);
    if (boosted === flower.state) return { ok: false, reason: 'nothing-to-speed' };
    const state = settleGrowthFields(boosted, nowMs, growMs);
    const placed = room.placed.map((item, at) => (at === index ? { ...item, state } : item));
    return { ok: true, room: { ...room, placed }, stage: state.stage };
}

// ─── weeds ───

export type PullWeedsResult =
    | { ok: true; room: RoomLayout; items: { itemId: string; qty: number }[]; clover: boolean }
    | { ok: false; reason: 'not-weeds' };

/**
 * Pull a weed patch: the cell is cleared and it pays `fiberYield` Plant
 * Fiber. A clover patch (`weeds_clover`) pays a Lucky Clover too. Whether a
 * patch has a clover was decided when it came up (`rollGarden`'s neglect
 * step) and is drawn on it, so pulling draws nothing.
 */
export function pullWeeds(room: RoomLayout, instanceId: string): PullWeedsResult {
    const item = room.placed.find(p => p.instanceId === instanceId);
    if (!item || !isWeedsRow(item.furnitureId)) return { ok: false, reason: 'not-weeds' };
    const clover = item.furnitureId === WEEDS_CLOVER_FURNITURE_ID;
    const items: { itemId: string; qty: number }[] = [{ itemId: WEED_FIBER_ITEM_ID, qty: BALANCE.gardenV2.weeds.fiberYield }];
    if (clover) items.push({ itemId: LUCKY_CLOVER_ITEM_ID, qty: 1 });
    return {
        ok: true,
        room: { ...room, placed: room.placed.filter(p => p.instanceId !== instanceId) },
        items,
        clover,
    };
}

// ─── seed bags ───

export type BagSeedlingResult =
    | { ok: true; room: RoomLayout; bag: GardenSeedBag }
    | { ok: false; reason: 'not-a-flower' | 'not-a-seed' };

/**
 * Dig a SEED up into a seed bag (Shovel): the placement leaves the room and
 * its species and genes (radiant mark included) are all the bag keeps. Only
 * a seed, because a seed bag is a packet of seeds; a grown flower is moved
 * whole with `transplantFlower` instead.
 */
export function bagSeedling(room: RoomLayout, instanceId: string): BagSeedlingResult {
    const item = room.placed.find(p => p.instanceId === instanceId);
    const flower = item ? asFlower(item) : undefined;
    if (!flower) return { ok: false, reason: 'not-a-flower' };
    if (flower.state.stage !== 'seed') return { ok: false, reason: 'not-a-seed' };
    return {
        ok: true,
        room: { ...room, placed: room.placed.filter(p => p.instanceId !== instanceId) },
        bag: { species: flower.species, genes: flower.state.genes },
    };
}

/**
 * A seed bag planted: a placement of the species' seed row at `cell`, an
 * unwatered seed (a mound) born on `dayKey` and planted at `plantedAtMs`
 * (#4607; undefined on an untrusted clock, and then its first trusted settle
 * plants it). The caller validates the cell (the editor's rule) and mints
 * the instance id.
 */
export function seedBagPlacement(
    bag: GardenSeedBag,
    cell: Cell,
    dayKey: string,
    instanceId: string,
    plantedAtMs?: number,
): PlacedItem {
    const state: FlowerState = { genes: bag.genes, stage: 'seed', birthDay: dayKey };
    if (plantedAtMs !== undefined && Number.isFinite(plantedAtMs)) state.plantedAt = Math.max(0, Math.round(plantedAtMs));
    return {
        instanceId,
        furnitureId: FLOWER_SPECIES_DEFS[bag.species].seedRow,
        x: cell.x,
        y: cell.y,
        rot: 0,
        layer: 'floor',
        state,
    };
}

/**
 * A seed bag as one short string, `species:genes` (`'pansy:222'`,
 * `'daisy:222+'`), for a gift or a trade to carry. The format is the whole
 * contract: a parcel note or a market listing stores this and nothing else.
 */
export function seedBagToken(bag: GardenSeedBag): string {
    return `${bag.species}:${bag.genes}`;
}

/** A token back to a seed bag, or null: an unknown species or a malformed genotype is not a seed. */
export function parseSeedBagToken(token: unknown): GardenSeedBag | null {
    if (typeof token !== 'string' || token.length > 40) return null;
    const at = token.indexOf(':');
    if (at <= 0) return null;
    const species = token.slice(0, at);
    const genes = token.slice(at + 1);
    if (!isFlowerSpecies(species) || !isGenotype(genes)) return null;
    return { species: species as FlowerSpecies, genes };
}
