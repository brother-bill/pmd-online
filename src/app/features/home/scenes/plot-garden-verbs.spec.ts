import { describe, expect, it, vi } from 'vitest';

import { HOME_INTERACT } from '../lib/home-interact';
import type { HomeInteraction, InteractTarget } from '../lib/home-interact';
import { getFurnitureDef } from '../../../shared/config/furniture-registry';
import type { FlowerState } from '../../../shared/lib/garden/garden';
import type { PlacedItem, RoomLayout } from '../../../shared/lib/home-layout/placement';
import type { GardenRollReport } from '../services/garden.service';
import { PlotScene } from './plot.scene';

vi.mock('phaser', async () => (await import('../../../../testing/phaser.mock')).phaserModuleMock());

/**
 * The plot's v2 garden verbs (doc 31 §2.4): the flower bed's choice (Water,
 * Pick, Dig up, Put in a seed bag, Compost), the weeds' Pull, carrying a
 * dug-up flower to where it is set down, a visitor's water and the roll's
 * new lines. The scene is the real prototype over a stand-in `this`; the
 * garden is a stub, because what each verb WRITES is `garden.service.spec`'s.
 */

const DAY = '2026-11-18';

function flower(stage: FlowerState['stage'], furnitureId = 'flowers_rose_1', x = 2, y = 2): PlacedItem {
    return { furnitureId, instanceId: `${furnitureId}-${x}-${y}`, layer: 'floor', x, y, rot: 0, state: { genes: '101', stage, birthDay: DAY } };
}

function target(item: PlacedItem, verb = HOME_INTERACT.water): InteractTarget {
    return { item, def: getFurnitureDef(item.furnitureId)!, verb, adjacent: false, cell: { x: item.x, y: item.y } };
}

function fixture(opts: { shovel?: boolean; compost?: boolean; visit?: 'live' | 'async' | null; pick?: string } = {}) {
    const yard: RoomLayout = { id: 'yard', w: 8, h: 8, placed: [] };
    const ok = { ok: true as const, dayKey: DAY };
    const garden = {
        hasShovel: vi.fn(async () => opts.shovel ?? false),
        hasCompost: vi.fn(async () => opts.compost ?? false),
        hasWateringCan: vi.fn(async () => true),
        pick: vi.fn(async () => ({ ...ok, itemId: 'bloom_pink' })),
        compost: vi.fn(async () => ({ ...ok, stage: 'bloom' })),
        bagSeed: vi.fn(async () => ({ ...ok, bag: { species: 'rose', genes: '101' } })),
        pullWeeds: vi.fn(async () => ({ ...ok, items: [{ itemId: 'plant_fiber', qty: 2 }] })),
        transplant: vi.fn(async (): Promise<unknown> => ok),
        gardenState: () => [{}],
    };
    const say = vi.fn(async () => undefined);
    const sayTexts = vi.fn(async () => undefined);
    const sayStory = vi.fn(async () => (opts.pick ? { 'flower-verb': opts.pick } : {}) as Record<string, string>);
    const visits = {
        visit: () => (opts.visit ? { kind: opts.visit } : null),
        readOnly: () => !!opts.visit,
        sendGardenWater: vi.fn(() => opts.visit === 'live'),
    };
    const scene = Object.assign(Object.create(PlotScene.prototype), {
        scene: { isActive: () => true },
        garden, visits,
        sayLines: say, sayTexts, sayStory,
        storyText: (key: string, params?: Record<string, string>) => (params ? `${key} ${JSON.stringify(params)}` : key),
        storyState: { speciesName: (species: string) => species.toUpperCase() },
        interiorOpen: false,
        yardRoom: () => yard,
        viewRoom: () => undefined,
        lotView: () => null,
        refreshInterior: vi.fn(),
        refreshYard: vi.fn(async () => undefined),
        playWateringVfx: vi.fn(async () => undefined),
        waterFlower: vi.fn(async () => undefined),
        wateringBusy: false,
        dialogBusy: false,
        yardOrigin: { x: 0, y: 0 },
        player: { sprite: { x: 4 * 16 + 8, y: 4 * 16 + 8 }, direction: 'down' },
        isUiCaptured: () => false,
    });
    const call = <T = unknown>(name: string, ...args: unknown[]): T => Reflect.get(PlotScene.prototype, name).call(scene, ...args) as T;
    return { scene, garden, say, sayTexts, sayStory, visits, call, yard };
}

describe('the flower bed\'s verbs (v2)', () => {
    it('waters at once when water is all a flower offers, as it always did', async () => {
        const f = fixture();
        await f.call('tendFlower', target(flower('bud')), { x: 0, y: 0 });
        expect(f.sayStory).not.toHaveBeenCalled();
        expect(f.scene.waterFlower).toHaveBeenCalledOnce();
    });

    it('asks which verb on a bloom with the tools, a way to leave it last, and does nothing on Leave', async () => {
        const f = fixture({ shovel: true, compost: true, pick: 'leave' });
        await f.call('tendFlower', target(flower('bloom')), { x: 0, y: 0 });
        const options = (f.sayStory.mock.calls[0] as unknown as [{ choice: { options: { key: string; label: string }[] } }[]])[0][0].choice.options;
        expect(options.map(option => option.key)).toEqual(['water', 'pick', 'dig', 'compost', 'leave']);
        expect(options.map(option => option.label)).toEqual([
            'story.home.interact.verb.water', 'story.home.garden.verb.pick', 'story.home.garden.verb.dig',
            'story.home.garden.verb.compost', 'story.home.garden.verb.leave',
        ]);
        expect(f.garden.pick).not.toHaveBeenCalled();
        expect(f.scene.waterFlower).not.toHaveBeenCalled();
    });

    it('picks a bloom through the garden, redraws and says so', async () => {
        const f = fixture({ pick: 'pick' });
        const item = flower('bloom');
        await f.call('tendFlower', target(item), { x: 0, y: 0 });
        expect(f.garden.pick).toHaveBeenCalledWith('yard', item.instanceId);
        expect(f.scene.refreshYard).toHaveBeenCalled();
        expect(f.say).toHaveBeenLastCalledWith(['story.home.garden.done.pick']);
    });

    it('says a refusal in its own words', async () => {
        const f = fixture({ compost: true, pick: 'compost' });
        f.garden.compost.mockResolvedValueOnce({ ok: false, reason: 'nothing-to-speed' } as never);
        await f.call('tendFlower', target(flower('bloom')), { x: 0, y: 0 });
        expect(f.say).toHaveBeenLastCalledWith(['story.home.garden.refused.nothing-to-speed']);
        expect(f.scene.refreshYard).not.toHaveBeenCalled();
    });

    it('puts a seed in a seed bag with the Shovel', async () => {
        const f = fixture({ shovel: true, pick: 'bag' });
        const item = flower('seed');
        await f.call('tendFlower', target(item), { x: 0, y: 0 });
        expect(f.garden.bagSeed).toHaveBeenCalledWith('yard', item.instanceId);
        expect(f.say).toHaveBeenLastCalledWith(['story.home.garden.done.bag']);
    });
});

describe('digging a flower up and setting it down (v2)', () => {
    it('carries the flower, outlines the cells in front of the walker, and plants it there in one move', async () => {
        const f = fixture({ shovel: true, pick: 'dig' });
        const item = flower('bloom', 'flowers_rose_1', 1, 1);
        await f.call('tendFlower', target(item), { x: 0, y: 0 });
        expect(f.scene.digging).toMatchObject({ roomId: 'yard', instanceId: item.instanceId, interior: false });
        expect(f.say).toHaveBeenLastCalledWith(['story.home.garden.done.carrying']);
        expect(f.garden.transplant).not.toHaveBeenCalled();

        // Standing on (4, 4) facing down: a 2×2 bed goes on (4, 5).
        f.sayStory.mockResolvedValueOnce({ 'flower-dig': 'plant' });
        await f.call('setDownDug');
        expect(f.garden.transplant).toHaveBeenCalledWith('yard', item.instanceId, 'yard', { x: 4, y: 5 });
        expect(f.say).toHaveBeenLastCalledWith(['story.home.garden.done.dig']);
        expect(f.scene.digging).toBeUndefined();
    });

    it('keeps carrying after a placement refusal, said in the editor\'s words', async () => {
        const f = fixture({ shovel: true, pick: 'dig' });
        await f.call('tendFlower', target(flower('bud')), { x: 0, y: 0 });
        f.garden.transplant.mockResolvedValueOnce({ ok: false, reason: 'occupied' });
        f.sayStory.mockResolvedValueOnce({ 'flower-dig': 'plant' });
        await f.call('setDownDug');
        expect(f.say).toHaveBeenLastCalledWith(['story.home.editor.blocked.occupied']);
        expect(f.scene.digging).toBeDefined();
    });

    it('puts it back with nothing written', async () => {
        const f = fixture({ shovel: true, pick: 'dig' });
        await f.call('tendFlower', target(flower('bud')), { x: 0, y: 0 });
        f.sayStory.mockResolvedValueOnce({ 'flower-dig': 'back' });
        await f.call('setDownDug');
        expect(f.garden.transplant).not.toHaveBeenCalled();
        expect(f.scene.digging).toBeUndefined();
        expect(f.say).toHaveBeenLastCalledWith(['story.home.garden.done.put-back']);
    });

    it('sends the interact key to the set-down while carrying', () => {
        const f = fixture();
        const setDown = vi.fn(async () => undefined);
        Object.assign(f.scene, { digging: { roomId: 'yard', instanceId: 'a', furnitureId: 'flowers_rose_1', interior: false }, setDownDug: setDown,
            departing: false, visitBusy: false, editor: { open: () => false } });
        f.call('interact');
        expect(setDown).toHaveBeenCalledOnce();
    });
});

describe('pulling weeds (v2)', () => {
    it('pulls a weed patch through the garden and says what came of it', async () => {
        const f = fixture();
        const weeds: PlacedItem = { furnitureId: 'weeds', instanceId: 'weeds-1', layer: 'floor', x: 1, y: 1, rot: 0 };
        const interaction = { kind: 'verb', target: target(weeds, HOME_INTERACT.pull) } as HomeInteraction;
        expect(f.call('dispatch', interaction, { x: 0, y: 0 })).toBe(true);
        await vi.waitFor(() => expect(f.say).toHaveBeenCalledWith(['story.home.garden.done.pull']));
        expect(f.garden.pullWeeds).toHaveBeenCalledWith('yard', 'weeds-1');
    });

    it('adds the clover line when a clover patch paid one', async () => {
        const f = fixture();
        f.garden.pullWeeds.mockResolvedValueOnce({ ok: true, dayKey: DAY, items: [{ itemId: 'plant_fiber', qty: 2 }, { itemId: 'lucky_clover', qty: 1 }] });
        const clover: PlacedItem = { furnitureId: 'weeds_clover', instanceId: 'clover-1', layer: 'floor', x: 1, y: 1, rot: 0 };
        await f.call('pullWeedsAt', target(clover, HOME_INTERACT.pull));
        expect(f.say).toHaveBeenLastCalledWith(['story.home.garden.done.pull', 'story.home.garden.done.clover']);
    });
});

describe('a friend\'s water (v2)', () => {
    const refused = (item: PlacedItem) => ({
        kind: 'refused', target: target(item), lineKey: 'story.home.visit.read-only',
    }) as HomeInteraction;

    it('lets a visitor with a can water a flower on a live visit, as a request to the owner', async () => {
        const f = fixture({ visit: 'live' });
        const item = flower('bloom');
        expect(f.call('dispatch', refused(item), { x: 0, y: 0 })).toBe(true);
        await vi.waitFor(() => expect(f.say).toHaveBeenCalledWith(['story.home.garden.done.visitor-sent']));
        expect(f.visits.sendGardenWater).toHaveBeenCalledWith('yard', item.instanceId);
        // On the flower it pours over, so the 3D frames list it there too.
        expect(f.scene.playWateringVfx).toHaveBeenCalledExactlyOnceWith(item.instanceId, expect.any(Number), expect.any(Number));
    });

    it('stops a visitor with no can before pouring', async () => {
        const f = fixture({ visit: 'live' });
        f.garden.hasWateringCan.mockResolvedValueOnce(false);
        f.call('dispatch', refused(flower('bloom')), { x: 0, y: 0 });
        await vi.waitFor(() => expect(f.say).toHaveBeenCalledWith(['story.home.garden.water.no-can']));
        expect(f.visits.sendGardenWater).not.toHaveBeenCalled();
    });

    it('keeps the refusal on a visit with nobody to ask', async () => {
        const f = fixture({ visit: 'async' });
        f.call('dispatch', refused(flower('bloom')), { x: 0, y: 0 });
        await vi.waitFor(() => expect(f.say).toHaveBeenCalledWith(['story.home.visit.read-only']));
        expect(f.visits.sendGardenWater).not.toHaveBeenCalled();
    });
});

describe('the roll\'s v2 lines', () => {
    function report(over: Partial<GardenRollReport>): GardenRollReport {
        return { rolled: true, dayKey: DAY, events: [], firstBlooms: [], tickets: 0, completed: [], rained: false, ...over };
    }

    it('says weeds, a resident\'s water by name, honey and a first radiant bloom, after the losses', async () => {
        const f = fixture();
        await f.call('narrateRoll', report({
            events: [
                { kind: 'wilted', instanceId: 'a', species: 'rose' },
                { kind: 'weeds', instanceId: 'a', species: 'rose' },
                { kind: 'helped', instanceId: 'a', species: 'rose', by: 'Oddish' },
                { kind: 'honey', instanceId: 'a', species: 'rose', roomId: 'yard' },
            ],
            firstRadiant: ['daisy'],
        }));
        expect(f.sayTexts).toHaveBeenCalledWith([
            'story.home.garden.roll.wilted',
            'story.home.garden.roll.weeds',
            'story.home.garden.roll.helped {"name":"ODDISH"}',
            'story.home.garden.roll.honey',
            'story.home.garden.roll.radiant',
        ]);
    });

    it('says nothing new on a roll without them', async () => {
        const f = fixture();
        await f.call('narrateRoll', report({ events: [{ kind: 'grew', instanceId: 'a', species: 'rose' }], firstRadiant: [] }));
        expect(f.sayTexts).toHaveBeenCalledWith(['story.home.garden.roll.grew']);
    });
});
