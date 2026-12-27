import { describe, expect, it, vi } from 'vitest';

import { HOME_INTERACT } from '../lib/home-interact';
import type { HomeInteraction, InteractTarget } from '../lib/home-interact';
import { getFurnitureDef } from '../../../shared/config/furniture-registry';
import type { FlowerState } from '../../../shared/lib/garden/garden';
import type { PlacedItem, RoomLayout } from '../../../shared/lib/home-layout/placement';
import type { GardenGrowthStatus, GardenRollReport } from '../services/garden.service';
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

const NOW = Date.UTC(2026, 10, 18, 12);
const HOUR = 3_600_000;

function fixture(opts: {
    shovel?: boolean; compost?: boolean; visit?: 'live' | 'async' | null; pick?: string; growth?: GardenGrowthStatus;
} = {}) {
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
        growthStatus: vi.fn((): GardenGrowthStatus => opts.growth ?? { stage: 'bud', nextStage: 'bloom', nextAtMs: NOW + 5 * HOUR, watered: false }),
    };
    const say = vi.fn(async () => undefined);
    const sayTexts = vi.fn(async () => undefined);
    // Answers the first line's choice, whatever its id, with `opts.pick`.
    const sayStory = vi.fn(async (lines: { choice?: { id: string } }[]) => {
        const id = lines[0]?.choice?.id ?? 'flower-verb';
        return (opts.pick ? { [id]: opts.pick } : {}) as Record<string, string>;
    });
    const visits = {
        visit: () => (opts.visit ? { kind: opts.visit } : null),
        readOnly: () => !!opts.visit,
        sendGardenWater: vi.fn(() => opts.visit === 'live'),
    };
    const scene = Object.assign(Object.create(PlotScene.prototype), {
        scene: { isActive: () => true },
        garden, visits,
        serverClock: { trusted: () => true, now: () => new Date(NOW) },
        harvestBed: vi.fn(async () => undefined),
        sayLines: say, sayTexts, sayStory,
        storyText: (key: string, params?: Record<string, string>) => (params ? `${key} ${JSON.stringify(params)}` : key),
        storyState: { speciesName: (species: string) => species.toUpperCase() },
        interiorOpen: false,
        yardRoom: () => yard,
        viewRoom: () => undefined,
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

/** The first story line the scene put up: its text and its choice. */
function asked(sayStory: ReturnType<typeof fixture>['sayStory']): { text: string; choice: { id: string; options: { key: string; label: string }[] } } {
    return (sayStory.mock.calls[0] as unknown as [{ text: string; choice: { id: string; options: { key: string; label: string }[] } }[]])[0][0];
}

describe('the flower bed\'s verbs (v2)', () => {
    it('opens the list with the status line even when Water is the only verb, Water first', async () => {
        const f = fixture({ pick: 'water' });
        const item = flower('bud');
        await f.call('tendFlower', target(item), { x: 0, y: 0 });
        const line = asked(f.sayStory);
        expect(f.garden.growthStatus).toHaveBeenCalledWith(item);
        expect(line.text).toContain('story.home.garden.status.named');
        expect(line.text).toContain('story.home.garden.status.growing');
        // The stub `storyText` writes a nested phrase's params as escaped JSON.
        expect(line.text).toContain('story.home.garden.status.eta.hours');
        expect(line.text).toMatch(/hours\\+":\\+"5/);
        expect(line.text).toContain('story.home.garden.status.not-watered');
        expect(line.text).not.toContain('story.home.garden.verb.prompt');
        expect(line.choice.options.map(option => option.key)).toEqual(['water', 'leave']);
        expect(f.scene.waterFlower).toHaveBeenCalledOnce();
    });

    it('says no time on an untrusted clock', async () => {
        const f = fixture({ pick: 'leave' });
        Object.assign(f.scene, { serverClock: { trusted: () => false, now: () => new Date(NOW) } });
        await f.call('tendFlower', target(flower('bud')), { x: 0, y: 0 });
        expect(asked(f.sayStory).text).toContain('story.home.garden.status.no-clock');
        expect(asked(f.sayStory).text).not.toContain('eta');
        expect(f.scene.waterFlower).not.toHaveBeenCalled();
    });

    it('asks which verb on a bloom with the tools, a way to leave it last, and does nothing on Leave', async () => {
        const f = fixture({ shovel: true, compost: true, pick: 'leave' });
        await f.call('tendFlower', target(flower('bloom')), { x: 0, y: 0 });
        const options = asked(f.sayStory).choice.options;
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

describe('a crop bed\'s choice (#4607)', () => {
    function crop(stage: FlowerState['stage']): PlacedItem {
        return { furnitureId: 'crop_bed_reviver', instanceId: 'crop-1', layer: 'floor', x: 1, y: 1, rot: 0, state: { genes: '000', stage, birthDay: DAY } };
    }

    it('asks Water while it grows, under its status line named by its row', async () => {
        const f = fixture({ pick: 'water' });
        const interaction = { kind: 'verb', target: target(crop('sprout')) } as HomeInteraction;
        expect(f.call('dispatch', interaction, { x: 0, y: 0 })).toBe(true);
        await vi.waitFor(() => expect(f.scene.waterFlower).toHaveBeenCalledOnce());
        const line = asked(f.sayStory);
        expect(line.text).toContain('story.home.garden.status.named {"name":"story.home.furniture.crop_bed_reviver"}');
        expect(line.choice.options.map(option => option.key)).toEqual(['water', 'leave']);
        expect(f.scene.harvestBed).not.toHaveBeenCalled();
    });

    it('asks Harvest once ripe, and the line reads ripe', async () => {
        const f = fixture({ pick: 'harvest', growth: { stage: 'bloom', nextStage: null, nextAtMs: null, watered: true } });
        const interaction = { kind: 'verb', target: target(crop('bloom'), { ...HOME_INTERACT.water, nameKey: 'story.home.interact.verb.harvest' }) } as HomeInteraction;
        f.call('dispatch', interaction, { x: 0, y: 0 });
        await vi.waitFor(() => expect(f.scene.harvestBed).toHaveBeenCalledOnce());
        const line = asked(f.sayStory);
        expect(line.choice.id).toBe('crop-verb');
        expect(line.choice.options.map(option => option.key)).toEqual(['harvest', 'leave']);
        expect(line.text).toContain('story.home.garden.status.stage-ripe');
        expect(line.text).toContain('story.home.garden.status.watered');
        expect(f.scene.waterFlower).not.toHaveBeenCalled();
    });

    it('does nothing on Leave', async () => {
        const f = fixture({ pick: 'leave' });
        await f.call('tendCrop', target(crop('seed')), { x: 0, y: 0 });
        expect(f.scene.waterFlower).not.toHaveBeenCalled();
        expect(f.scene.harvestBed).not.toHaveBeenCalled();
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
        const f = fixture({ visit: 'live', pick: 'water' });
        const item = flower('bloom');
        expect(f.call('dispatch', refused(item), { x: 0, y: 0 })).toBe(true);
        await vi.waitFor(() => expect(f.sayStory).toHaveBeenCalledOnce());
        expect(asked(f.sayStory).text).toContain('story.home.garden.status.named');
        expect(asked(f.sayStory).choice.options.map(option => option.key)).toEqual(['water', 'leave']);
        await vi.waitFor(() => expect(f.say).toHaveBeenCalledWith(['story.home.garden.done.visitor-sent']));
        expect(f.visits.sendGardenWater).toHaveBeenCalledWith('yard', item.instanceId);
        // On the flower it pours over, so the 3D frames list it there too.
        expect(f.scene.playWateringVfx).toHaveBeenCalledExactlyOnceWith(item.instanceId, expect.any(Number), expect.any(Number));
    });

    it('stops a visitor with no can before pouring', async () => {
        const f = fixture({ visit: 'live', pick: 'water' });
        f.garden.hasWateringCan.mockResolvedValueOnce(false);
        f.call('dispatch', refused(flower('bloom')), { x: 0, y: 0 });
        await vi.waitFor(() => expect(f.say).toHaveBeenCalledWith(['story.home.garden.water.no-can']));
        expect(f.visits.sendGardenWater).not.toHaveBeenCalled();
    });

    it('reads the status line out, then the refusal, on a visit with nobody to ask', async () => {
        const f = fixture({ visit: 'async' });
        f.call('dispatch', refused(flower('bloom')), { x: 0, y: 0 });
        await vi.waitFor(() => expect(f.sayTexts).toHaveBeenCalledOnce());
        const [lines] = f.sayTexts.mock.calls[0] as unknown as [string[]];
        expect(lines[0]).toContain('story.home.garden.status.growing');
        expect(lines[1]).toBe('story.home.visit.read-only');
        expect(f.sayStory).not.toHaveBeenCalled();
        expect(f.visits.sendGardenWater).not.toHaveBeenCalled();
    });

    it('lets a visitor leave the list without pouring', async () => {
        const f = fixture({ visit: 'live', pick: 'leave' });
        f.call('dispatch', refused(flower('bloom')), { x: 0, y: 0 });
        await vi.waitFor(() => expect(f.sayStory).toHaveBeenCalledOnce());
        expect(f.scene.playWateringVfx).not.toHaveBeenCalled();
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

describe('the planting guide on arriving home (#4607)', () => {
    function arrive(opts: { readOnly?: boolean; roomScene?: boolean; preview?: boolean; owns?: boolean; thanked?: boolean; stays?: boolean } = {}) {
        const maybeShow = vi.fn(async () => true);
        const order: string[] = [];
        const scene = Object.assign(Object.create(PlotScene.prototype) as object, {
            roomScene: opts.roomScene ?? false,
            visits: { readOnly: () => opts.readOnly ?? false },
            mapPreview: { active: () => opts.preview ?? false },
            stageOwns: () => opts.owns ?? true,
            plantingGuide: { maybeShow: vi.fn(async () => { order.push('guide'); return maybeShow(); }) },
            crashReports: { reportRejection: () => () => undefined },
            maybeThankForRescue: vi.fn(async () => { order.push('thanks'); return opts.thanked ?? true; }),
            maybeWelcomeHome: vi.fn(async () => { order.push('welcome'); }),
            maybeAskForCamp: vi.fn(async () => { order.push('camp'); return opts.stays ?? true; }),
        });
        const story = () => Reflect.apply(Reflect.get(PlotScene.prototype, 'playHomeStory') as (stage: object) => Promise<void>, scene, [{ generation: 1, owner: 0 }]);
        return { story, maybeShow, order };
    }

    it('asks the guide for the owner, after the arrival lines', async () => {
        const a = arrive();
        await a.story();
        expect(a.maybeShow).toHaveBeenCalledOnce();
        expect(a.order).toEqual(['camp', 'thanks', 'welcome', 'guide']);
    });

    it('leaves the scenes to the new stage when another camp was picked', async () => {
        const a = arrive({ stays: false });
        await a.story();
        expect(a.order).toEqual(['camp']);
    });

    it('never asks for a visitor, a room, a map preview or a stage that moved on', async () => {
        for (const opts of [{ readOnly: true }, { roomScene: true }, { preview: true }, { owns: false }]) {
            const a = arrive(opts);
            await a.story();
            expect(a.maybeShow, JSON.stringify(opts)).not.toHaveBeenCalled();
        }
    });

    it('waits for a thank-you that did not finish, as the welcome does', async () => {
        const a = arrive({ thanked: false });
        await a.story();
        expect(a.maybeShow).not.toHaveBeenCalled();
    });
});
