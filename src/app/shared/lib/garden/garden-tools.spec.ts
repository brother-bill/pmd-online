import { describe, expect, it } from 'vitest';
import { BALANCE } from '../../config/balance.config';
import {
    LUCKY_CLOVER_ITEM_ID,
    WEEDS_CLOVER_FURNITURE_ID,
    WEEDS_FURNITURE_ID,
    WEED_FIBER_ITEM_ID,
    bloomItemId,
} from '../../config/flower-genetics';
import {
    bagSeedling,
    compostFlower,
    parseSeedBagToken,
    pickBloom,
    pullWeeds,
    seedBagPlacement,
    seedBagToken,
    transplantFlower,
    wateringTargets,
} from './garden-tools';
import { asFlower, sanitizeFlowerState } from './garden';
import { HOUR_MS } from './garden-growth';
import type { FlowerState } from './garden';
import type { PlacedItem, RoomLayout } from '../home-layout/placement';

/**
 * Garden v2's verbs (doc 31 §2.4): what a Shovel, a pair of hands, Compost
 * and a seed bag do to a flower. The bag and the writes are the service's;
 * these are the rules.
 */

function room(placed: PlacedItem[], id = 'yard'): RoomLayout {
    return { id, w: 8, h: 4, placed };
}

function tulip(instanceId: string, x: number, y: number, state: Partial<FlowerState> = {}): PlacedItem {
    return {
        instanceId, furnitureId: 'flowers_town_3', x, y, rot: 0, layer: 'floor',
        state: { genes: '111', stage: 'bloom', birthDay: '2026-05-01', wateredDay: '2026-05-03', ...state },
    };
}

/** A server instant the growth specs work at. */
const NOW = Date.UTC(2026, 4, 3, 15);

function weeds(instanceId: string, x: number, y: number): PlacedItem {
    return { instanceId, furnitureId: WEEDS_FURNITURE_ID, x, y, rot: 0, layer: 'floor' };
}

describe('the Shovel: a flower moves whole', () => {
    it('keeps genes, stage, water and birth day, and its instance id', () => {
        const start = [room([tulip('a', 1, 1, { genes: '222+', stage: 'bud' })])];
        const moved = transplantFlower({
            rooms: start, fromRoomId: 'yard', instanceId: 'a', toRoomId: 'yard', to: { x: 5, y: 2 }, tier: 4, bucketCount: 1,
        });
        expect(moved.ok).toBe(true);
        if (!moved.ok) return;
        const item = moved.rooms[0].placed[0];
        expect(item.instanceId).toBe('a');
        expect([item.x, item.y]).toEqual([5, 2]);
        expect(item.state).toEqual(start[0].placed[0].state);
        // A pure function: the old layout is untouched.
        expect(start[0].placed[0].x).toBe(1);
    });

    it('moves between rooms and keeps the slot buckets honest', () => {
        const rooms = [room([tulip('a', 1, 1)]), { id: 'main', w: 6, h: 6, placed: [] }];
        const moved = transplantFlower({
            rooms, fromRoomId: 'yard', instanceId: 'a', toRoomId: 'main', to: { x: 2, y: 3 }, tier: 4, bucketCount: 0,
        });
        expect(moved.ok).toBe(true);
        if (!moved.ok) return;
        expect(moved.rooms[0].placed).toHaveLength(0);
        expect(moved.rooms[1].placed.map(p => p.instanceId)).toEqual(['a']);
        expect(asFlower(moved.rooms[1].placed[0])?.state.genes).toBe('111');
    });

    it('refuses where the editor would, and refuses what is not a flower', () => {
        const rooms = [room([tulip('a', 1, 1), tulip('b', 3, 1), weeds('w', 6, 1)])];
        const base = { rooms, fromRoomId: 'yard', toRoomId: 'yard', tier: 4, bucketCount: 3 };
        expect(transplantFlower({ ...base, instanceId: 'a', to: { x: 3, y: 1 } })).toEqual({ ok: false, reason: 'occupied' });
        expect(transplantFlower({ ...base, instanceId: 'a', to: { x: 9, y: 1 } })).toEqual({ ok: false, reason: 'out-of-bounds' });
        expect(transplantFlower({ ...base, instanceId: 'w', to: { x: 0, y: 0 } })).toEqual({ ok: false, reason: 'not-a-flower' });
        expect(transplantFlower({ ...base, instanceId: 'a', to: { x: 0, y: 0 }, blockedGround: new Set(['0,0']) }))
            .toEqual({ ok: false, reason: 'not-your-ground' });
    });
});

describe('picking (no Shovel needed)', () => {
    it('turns a bloom into a bloom item of its colour and leaves a stem', () => {
        const picked = pickBloom(room([tulip('a', 1, 1, { genes: '101' })]), 'a');
        expect(picked).toMatchObject({ ok: true, itemId: bloomItemId('red') });
        if (!picked.ok) return;
        const state = asFlower(picked.room.placed[0])!.state;
        expect(state.stage).toBe(BALANCE.gardenV2.pickRegrowStage);
        expect(state.genes).toBe('101');
        expect(state.wateredDay).toBe('2026-05-03');
    });

    it('sends the plant back to the bud threshold, so it opens again after the last third (#4607)', () => {
        const picked = pickBloom(room([tulip('a', 1, 1, { plantedAt: NOW - 30 * HOUR_MS, boostMs: 6 * HOUR_MS })]), 'a', NOW);
        if (!picked.ok) throw new Error('not picked');
        const state = asFlower(picked.room.placed[0])!.state;
        // Two thirds of a 24-hour flower already grown at NOW, and the boost spent.
        expect(state).toMatchObject({ stage: 'bud', plantedAt: NOW - 16 * HOUR_MS });
        expect(state.boostMs).toBeUndefined();
        // Untrusted, no anchor: the first trusted settle plants it on the same rung.
        const offline = pickBloom(room([tulip('a', 1, 1, { plantedAt: NOW - 30 * HOUR_MS })]), 'a', null);
        expect(offline.ok && asFlower(offline.room.placed[0])!.state.plantedAt).toBeUndefined();
    });

    it('picks only an open, healthy bloom', () => {
        expect(pickBloom(room([tulip('a', 1, 1, { stage: 'bud' })]), 'a')).toEqual({ ok: false, reason: 'not-in-bloom' });
        expect(pickBloom(room([tulip('a', 1, 1, { stage: 'wilted' })]), 'a')).toEqual({ ok: false, reason: 'not-in-bloom' });
        expect(pickBloom(room([weeds('w', 1, 1)]), 'w')).toEqual({ ok: false, reason: 'not-a-flower' });
        expect(pickBloom(room([]), 'missing')).toEqual({ ok: false, reason: 'not-a-flower' });
    });
});

describe('Compost (#4607: hours off the growing time)', () => {
    const seedAt = (hoursAgo: number, extra: Partial<FlowerState> = {}) =>
        tulip('a', 1, 1, { stage: 'seed', plantedAt: NOW - hoursAgo * HOUR_MS, ...extra });

    it('takes compostBoostHours off a growing flower and settles it', () => {
        const fed = compostFlower(room([seedAt(1)]), 'a', NOW);
        if (!fed.ok) throw new Error('refused');
        const state = asFlower(fed.room.placed[0])!.state;
        expect(state.boostMs).toBe(BALANCE.gardenV2.compostBoostHours * HOUR_MS);
        // 1 h grown + 8 h of Compost is past the sprout's 8 h.
        expect(fed.stage).toBe('sprout');
        expect(state.stage).toBe('sprout');
    });

    it('never carries growth past bloom from the boost alone', () => {
        // A bud 20 h along has 4 h left: Compost takes those 4, and opens it now.
        const fed = compostFlower(room([seedAt(20, { stage: 'bud' })]), 'a', NOW);
        if (!fed.ok) throw new Error('refused');
        expect(fed.stage).toBe('bloom');
        expect(asFlower(fed.room.placed[0])!.state.boostMs).toBe(4 * HOUR_MS);
    });

    it('has nothing to do for a bloom, a wilt, or a bed no trusted clock has planted', () => {
        expect(compostFlower(room([tulip('a', 1, 1)]), 'a', NOW)).toEqual({ ok: false, reason: 'nothing-to-speed' });
        expect(compostFlower(room([tulip('a', 1, 1, { stage: 'wilted' })]), 'a', NOW)).toEqual({ ok: false, reason: 'nothing-to-speed' });
        expect(compostFlower(room([seedAt(1)]), 'a', null)).toEqual({ ok: false, reason: 'nothing-to-speed' });
        expect(compostFlower(room([tulip('a', 1, 1, { stage: 'seed' })]), 'a', NOW)).toEqual({ ok: false, reason: 'nothing-to-speed' });
        expect(compostFlower(room([weeds('w', 1, 1)]), 'w', NOW)).toEqual({ ok: false, reason: 'not-a-flower' });
    });

    it('does not water what it feeds', () => {
        const fed = compostFlower(room([seedAt(1, { wateredDay: undefined })]), 'a', NOW);
        expect(fed.ok && asFlower(fed.room.placed[0])!.state.wateredDay).toBeUndefined();
    });
});

describe('pulling weeds', () => {
    it('clears the patch and pays Plant Fiber, and nothing more from a plain patch', () => {
        const pulled = pullWeeds(room([weeds('w', 1, 1), tulip('a', 3, 1)]), 'w');
        expect(pulled.ok).toBe(true);
        if (!pulled.ok) return;
        expect(pulled.room.placed.map(p => p.instanceId)).toEqual(['a']);
        expect(pulled.items).toEqual([{ itemId: WEED_FIBER_ITEM_ID, qty: BALANCE.gardenV2.weeds.fiberYield }]);
        expect(pulled.clover).toBe(false);
    });

    it('pays the Lucky Clover a clover patch shows, every time', () => {
        const clover: PlacedItem = { ...weeds('c', 1, 1), furnitureId: WEEDS_CLOVER_FURNITURE_ID };
        const pulled = pullWeeds(room([clover, tulip('a', 3, 1)]), 'c');
        expect(pulled).toEqual({
            ok: true,
            room: room([tulip('a', 3, 1)]),
            items: [{ itemId: WEED_FIBER_ITEM_ID, qty: BALANCE.gardenV2.weeds.fiberYield }, { itemId: LUCKY_CLOVER_ITEM_ID, qty: 1 }],
            clover: true,
        });
        // Nothing is drawn at the pull, so a replay is the same pull.
        expect(pullWeeds(room([clover, tulip('a', 3, 1)]), 'c')).toEqual(pulled);
    });

    it('pulls only weeds', () => {
        expect(pullWeeds(room([tulip('a', 1, 1)]), 'a')).toEqual({ ok: false, reason: 'not-weeds' });
        expect(pullWeeds(room([weeds('w', 1, 1)]), 'missing')).toEqual({ ok: false, reason: 'not-weeds' });
    });
});

describe('seed bags', () => {
    it('bags a seed with its genes and leaves the room without it', () => {
        const dug = bagSeedling(room([tulip('a', 1, 1, { stage: 'seed', genes: '222+' })]), 'a');
        expect(dug).toMatchObject({ ok: true, bag: { species: 'tulip', genes: '222+' } });
        expect(dug.ok && dug.room.placed).toEqual([]);
        expect(bagSeedling(room([tulip('a', 1, 1)]), 'a')).toEqual({ ok: false, reason: 'not-a-seed' });
    });

    it('plants a bag as an unwatered seed of the species\' seed row', () => {
        const item = seedBagPlacement({ species: 'daisy', genes: '012' }, { x: 2, y: 2 }, '2026-05-04', 'id-1');
        expect(item).toMatchObject({ instanceId: 'id-1', furnitureId: 'flowers_town_1', x: 2, y: 2 });
        expect(sanitizeFlowerState(item.state, item.furnitureId)).toEqual({ genes: '012', stage: 'seed', birthDay: '2026-05-04' });
        // #4607: planted at the trusted instant it is handed.
        const timed = seedBagPlacement({ species: 'daisy', genes: '012' }, { x: 2, y: 2 }, '2026-05-04', 'id-2', NOW);
        expect(timed.state).toMatchObject({ stage: 'seed', plantedAt: NOW });
    });

    it('round-trips a gift token and refuses anything that is not a seed', () => {
        for (const bag of [{ species: 'pansy' as const, genes: '222' }, { species: 'daisy' as const, genes: '012+' }]) {
            expect(parseSeedBagToken(seedBagToken(bag))).toEqual(bag);
        }
        for (const bad of ['', 'pansy', 'pansy:', 'pansy:333', 'bramble:111', ':111', 'toString:111', 7, null, `daisy:${'1'.repeat(60)}`]) {
            expect(parseSeedBagToken(bad), String(bad)).toBeNull();
        }
    });
});

describe('watering can reach', () => {
    it('is the bed you face at reach 0, and its neighbours at reach 1', () => {
        const yard = room([tulip('a', 1, 1), tulip('b', 2, 2), tulip('c', 4, 1), weeds('w', 1, 2)]);
        expect(wateringTargets(yard, 'a', 0).map(p => p.instanceId)).toEqual(['a']);
        expect(wateringTargets(yard, 'a', 1).map(p => p.instanceId)).toEqual(['a', 'b']);
        expect(wateringTargets(yard, 'a', 3).map(p => p.instanceId)).toEqual(['a', 'b', 'c']);
        expect(wateringTargets(yard, 'w', 1)).toEqual([]);
    });
});
