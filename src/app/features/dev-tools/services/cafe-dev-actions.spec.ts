import { describe, expect, it, vi } from 'vitest';
import { DEFAULT_BLUEPRINT_ID, getBlueprint } from '../../restaurant/config/restaurant/blueprints';
import { DUNGEON_SPAWN_TABLES } from '../../dungeon/config/dungeon-spawn-tables.generated';
import { botWonCheckpoint } from '../../restaurant/lib/kitchen/kitchen-bot';
import type { KitchenSetup } from '../../restaurant/lib/kitchen/kitchen-machine';
import { initKitchen } from '../../restaurant/lib/kitchen/kitchen-machine';
import { parseRestaurantCheckpoint } from '../../restaurant/lib/kitchen/kitchen-parse';
import type { RestaurantCheckpoint } from '../../restaurant/lib/kitchen/kitchen-run';
import { UPGRADE_IDS, upgradeMax } from '../../restaurant/lib/kitchen/kitchen-run';
import { RECIPES } from '../../../shared/config/cafe/recipes.config';
import type { CafeDevKitchen } from './cafe-dev-actions';
import {
    CAFE_DEV_DAYS,
    devRunCheckpoint,
    everyUpgrade,
    isCafeScene,
    runCafeDevAction,
    sendCafeServiceAction,
} from './cafe-dev-actions';
import { gridOf, stepKitchen } from '../../restaurant/lib/kitchen/kitchen-machine';
import type { KitchenState } from '../../restaurant/lib/kitchen/kitchen-machine';
import type { KitchenHostInput } from '../../restaurant/lib/kitchen/kitchen-protocol';

/**
 * Dev tools → Café's scene seam (#4264 item 13): the run it plants, and the
 * duck-typed reach into the live café.
 */

/** The café's solo run as `RestaurantScene.runSetup` deals it: the Open Kitchen's menu, no assists. */
const OPEN = getBlueprint(DEFAULT_BLUEPRINT_ID)!;
const SOLO_RUN: KitchenSetup = {
    seed: 4264,
    blueprintId: OPEN.id,
    menu: [...OPEN.defaultMenu],
    chefs: [{ peer: 'me', species: '0025' }],
    species: (DUNGEON_SPAWN_TABLES['tiny-woods'] ?? []).map(entry => entry.species),
    run: { dishes: RECIPES.map(dish => dish.id), playlist: [] },
};
const META = { savedAt: 1_790_000_000_000, palette: { tileset: 'tiny_woods', variant: 'a' } };
/** `PLANT_SEEDS` fresh seeds after the setup's, as the scene tries them. */
const SEEDS = Array.from({ length: 8 }, (_, i) => SOLO_RUN.seed + 1 + i);

let won: RestaurantCheckpoint | null | undefined;
function wonRun(): RestaurantCheckpoint {
    if (won === undefined) won = botWonCheckpoint(SOLO_RUN, META, SEEDS);
    expect(won, 'the crew bot wins a solo day 1 on one of the seeds tried').not.toBeNull();
    return won!;
}

describe('cafe-dev-actions: the planted dev run', () => {
    it('every upgrade, each as often as a run may own it', () => {
        const all = everyUpgrade();
        for (const id of UPGRADE_IDS) expect(all.filter(u => u === id), id).toHaveLength(upgradeMax(id));
        expect(all).toEqual([...all].sort());
    });

    it('lands on every day 1–10 as a checkpoint Continue accepts, every upgrade bought', () => {
        const base = wonRun();
        expect(CAFE_DEV_DAYS).toBe(10);
        for (let day = 1; day <= CAFE_DEV_DAYS; day++) {
            const cp = devRunCheckpoint(base, day, META.savedAt + day);
            const parsed = parseRestaurantCheckpoint(JSON.parse(JSON.stringify(cp)));
            expect(parsed, `day ${day}`).not.toBeNull();
            expect(parsed!.day).toBe(day);
            expect(parsed!.upgrades).toEqual(everyUpgrade());
            expect(parsed!.ledger.map(row => row.day)).toEqual(Array.from({ length: day - 1 }, (_, i) => i + 1));
            expect(parsed!.runId).toBe(base.runId);
        }
        // The won checkpoint itself is not edited.
        expect(base.day).toBe(2);
        expect(base.upgrades).toEqual([]);
    });

    it('resumes in that day\'s planning with every upgrade in the room', () => {
        const cp = devRunCheckpoint(wonRun(), 6, META.savedAt);
        const s = initKitchen({ ...SOLO_RUN, resume: cp });
        expect(s.phase).toBe('planning');
        expect(s.run?.day).toBe(6);
        expect(s.run?.status).toBe('on');
        expect(s.appliances).toEqual(everyUpgrade());
    });
});

describe('cafe-dev-actions: reaching the live café', () => {
    it('anything without `cafeDevAction` is not the café, the dungeon included', async () => {
        const dungeon = { devAction: vi.fn(() => null) };
        for (const scene of [undefined, null, {}, dungeon]) {
            expect(isCafeScene(scene)).toBe(false);
            await expect(runCafeDevAction(scene, { kind: 'startRun', day: 3 })).resolves.toBe('not-in-cafe');
        }
        expect(dungeon.devAction).not.toHaveBeenCalled();
    });

    it('the café gets the action and answers for it', async () => {
        const cafe = { cafeDevAction: vi.fn(async () => 'busy' as const) };
        expect(isCafeScene(cafe)).toBe(true);
        await expect(runCafeDevAction(cafe, { kind: 'wear', id: 'sign_chalk' })).resolves.toBe('busy');
        expect(cafe.cafeDevAction).toHaveBeenCalledWith({ kind: 'wear', id: 'sign_chalk' });
    });
});

describe('Dev tools → Café: Spawn group and End service (sendCafeServiceAction)', () => {
    const DINER: KitchenSetup = {
        seed: 4264,
        blueprintId: 'diner',
        menu: ['apple_slices', 'oran_stew', 'sitrus_sizzle'],
        chefs: [{ peer: 'me', species: 'Pikachu' }],
        countdownSeconds: 0,
    };

    function kitchen(state: KitchenState, isHost = true): CafeDevKitchen & { sent: KitchenHostInput[] } {
        const sent: KitchenHostInput[] = [];
        return { isHost, state, sent, host: input => (isHost ? sent.push(input) > 0 : false) };
    }

    it('the host sends devSpawn and devClose into the next frame', () => {
        const k = kitchen(stepKitchen(initKitchen(DINER), []));
        expect(sendCafeServiceAction(k, { kind: 'spawn', order: ['oran_stew', ''] })).toBeNull();
        expect(sendCafeServiceAction(k, { kind: 'close' })).toBeNull();
        expect(k.sent).toEqual([{ kind: 'devSpawn', order: ['oran_stew', ''] }, { kind: 'devClose' }]);
    });

    it('sends nothing, and says why, outside a service, from a party cook, for a dish not cooked today, or at a full door', () => {
        const serving = stepKitchen(initKitchen(DINER), []);
        expect(sendCafeServiceAction(null, { kind: 'close' })).toBe('no-service');

        const cook = kitchen(serving, false);
        expect(sendCafeServiceAction(cook, { kind: 'spawn', order: [''] })).toBe('not-host');
        expect(sendCafeServiceAction(cook, { kind: 'close' })).toBe('not-host');

        const host = kitchen(serving);
        expect(sendCafeServiceAction(host, { kind: 'spawn', order: ['steak'] })).toBe('bad-dish');

        const countdown = kitchen(initKitchen({ ...DINER, countdownSeconds: 3 }));
        expect(sendCafeServiceAction(countdown, { kind: 'spawn', order: [''] })).toBe('no-service');

        const ended = structuredClone(serving);
        ended.phase = 'ended';
        expect(sendCafeServiceAction(kitchen(ended), { kind: 'close' })).toBe('no-service');

        const full = structuredClone(serving);
        const grid = gridOf(full);
        for (const t of grid.tables) full.cells[t].count = 1;
        full.customers = grid.queue.map((_, i) => ({
            id: 1000 + i, phase: 'queue', members: [], table: -1, patience: 1, patienceMax: 1, timer: 0, angry: false,
        }));
        expect(sendCafeServiceAction(kitchen(full), { kind: 'spawn', order: [''] })).toBe('door-full');
        expect(host.sent).toEqual([]);
    });
});
