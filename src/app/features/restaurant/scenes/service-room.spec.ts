import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
vi.mock('phaser', async () =>
    (await import('../../../../testing/phaser.mock')).phaserModuleMock(),
);
import { BALANCE } from '../../../shared/config/balance.config';
import { DEFAULT_BLUEPRINT_ID } from '../config/restaurant/blueprints';
import type { KitchenSetup } from '../lib/kitchen/kitchen-machine';
import { KitchenLink } from './kitchen-link';
import { RestaurantScene } from './restaurant.scene';
import type { RestaurantSceneData } from './restaurant.scene';
import { paletteFor } from './restaurant-map';
import type { WeeklyShiftDialogData } from '../ui/dialog/weekly-shift/weekly-shift-dialog.component';
import { weeklyShiftFor } from '../config/weekly-shift.config';
import { emptyRestaurantRecord } from '../lib/economy/restaurant-records';
import type { PmdRestaurantRecord } from '../lib/economy/restaurant-records';
import { initKitchen } from '../lib/kitchen/kitchen-machine';
import type { WeeklyShiftEnd } from '../services/restaurant-records.service';
import { of } from 'rxjs';

/**
 * A service runs in the room on screen, or the room is rebuilt for it first
 * (owner playtest 2026-11-13). Spinda's tutorial shift, the first shift
 * every player works, used to run the Diner's machine under the default
 * Open Kitchen's art and colliders, so the chef stopped at counters nobody
 * could see and walked through the pass that was drawn. It runs in the
 * Open Kitchen now, the room the player walked into (owner, 2026-11-14),
 * and the scene's one gate (`startService`) rebuilds the room for any
 * setup on another layout. `room-art.spec.ts` replays the old room pair.
 * Driven on a prototype stand-in, as a real scene needs a game.
 */
function makeScene(blueprintId: string) {
    const restarts: RestaurantSceneData[] = [];
    const entered: string[] = [];
    const scene = Object.assign(Object.create(RestaurantScene.prototype), {
        blueprintId,
        palette: paletteFor('tiny-woods'),
        player: { sprite: {} },
        kitchen: undefined,
        joiningRun: undefined,
        session: { selfId: 'me' },
        lobby: { cafeCard: () => null },
        kitchenSession: {},
        debugTutorialSeconds: undefined,
        records: { load: async () => ({ tutorialDone: false }), record: () => ({ tutorialDone: false }) },
        scene: { isActive: () => true },
        sayStory: async () => ({}),
        storyText: (key: string) => key,
        dialogService: { confirm: async () => true },
        quickStartSetup: () => ({ seed: 7, blueprintId, chefs: [{ peer: 'me', species: '0004' }], species: ['Pikachu'] }),
        restartVisit: vi.fn((data: RestaurantSceneData) => void restarts.push(data)),
        enterService: vi.fn(async (_kitchen: unknown, _key: string, tutorial: boolean) => void entered.push(tutorial ? 'tutorial' : 'service')),
    }) as RestaurantScene;
    return { scene, restarts, entered };
}

describe('RestaurantScene runs a service only in the room on screen', () => {
    it('starts Spinda’s shift in the room the player walked into, with no room change', async () => {
        vi.spyOn(KitchenLink, 'start').mockReturnValue({} as KitchenLink);
        const { scene, restarts, entered } = makeScene(DEFAULT_BLUEPRINT_ID);
        expect(BALANCE.restaurant.tutorial.blueprintId).toBe(DEFAULT_BLUEPRINT_ID);
        await (scene as unknown as { offerTutorialFirst(): Promise<boolean> }).offerTutorialFirst();
        expect(restarts).toEqual([]);
        expect(entered).toEqual(['tutorial']);
        vi.restoreAllMocks();
    });

    it('rebuilds the room into a setup’s own layout before it starts, the tutorial flag and all', async () => {
        vi.spyOn(KitchenLink, 'start').mockReturnValue({} as KitchenLink);
        const { scene, restarts, entered } = makeScene(DEFAULT_BLUEPRINT_ID);
        const setup: KitchenSetup = { seed: 1, blueprintId: 'diner', menu: ['steak'], chefs: [{ peer: 'me', species: '0004' }] };
        await scene.startService(setup, { tutorial: true });
        expect(entered).toEqual([]);
        expect(KitchenLink.start).not.toHaveBeenCalled();
        expect(restarts).toEqual([{ blueprintId: 'diner', paletteDungeon: 'tiny-woods', pendingStart: setup, pendingTutorial: true }]);

        const rebuilt = makeScene('diner');
        (rebuilt.scene as unknown as { onInit(data: object): void }).onInit(restarts[0]);
        const internals = rebuilt.scene as unknown as { pendingStart?: KitchenSetup; pendingTutorial: boolean };
        expect(internals.pendingStart).toEqual(setup);
        expect(internals.pendingTutorial).toBe(true);
        await rebuilt.scene.startService(internals.pendingStart!, { tutorial: internals.pendingTutorial });
        expect(rebuilt.restarts).toEqual([]);
        expect(rebuilt.entered).toEqual(['tutorial']);
        vi.restoreAllMocks();
    });

    it('starts a service on the room’s own layout in place', async () => {
        vi.spyOn(KitchenLink, 'start').mockReturnValue({} as KitchenLink);
        const { scene, restarts, entered } = makeScene('terrace');
        await scene.startService({ seed: 1, blueprintId: 'terrace', menu: ['steak'], chefs: [{ peer: 'me', species: '0004' }] });
        expect(restarts).toEqual([]);
        expect(entered).toEqual(['service']);
        vi.restoreAllMocks();
    });

    it("cooks the Zosma café over the crew's room with one chef too, or no visitor's order would reach the stove", async () => {
        const start = vi.spyOn(KitchenLink, 'start').mockReturnValue({} as KitchenLink);
        const alone = { seed: 1, blueprintId: 'terrace', menu: ['steak'], chefs: [{ peer: 'me', species: '0004' }] };
        const soloOf = () => start.mock.lastCall![2];
        const { scene } = makeScene('terrace');
        await scene.startService(alone);
        expect(soloOf()).toBe(true);

        Object.assign(scene, { lobby: { cafeCard: () => ({ menu: ['steak'] }) } });
        await scene.startService(alone);
        expect(soloOf()).toBe(false);
        // A run takes no guests, and Spinda's own shifts are always a room of one.
        await scene.startService({ ...alone, run: { dishes: ['steak'] } });
        expect(soloOf()).toBe(true);
        await scene.startService(alone, { tutorial: true });
        expect(soloOf()).toBe(true);
        vi.restoreAllMocks();
    });
});

/**
 * The Weekly Shift in the scene (doc 45 §20.2): what it starts depends on the
 * week alone, it stays the Weekly Shift across the rebuild into its layout
 * and across *Restart*, it is a room of one in a party too, and the room it
 * was started from comes back after it.
 */
describe('RestaurantScene’s Weekly Shift', () => {
    it('sends a best still waiting when the title card opens, and does not wait on it', async () => {
        const { scene } = makeScene('diner');
        const sendBest = vi.fn(() => new Promise<void>(() => undefined));
        const opened = vi.fn((..._args: unknown[]) => ({ closed: of(undefined) }));
        Object.assign(scene, {
            dialogBusy: false,
            cafeWeekly: { sendBest },
            records: { payOwed: async () => 0, load: async () => emptyRestaurantRecord(), record: () => emptyRestaurantRecord(), showRunSign: vi.fn() },
            dialogService: { open: opened },
        });
        await (scene as unknown as { openTitle(): Promise<void> }).openTitle();
        expect(sendBest).toHaveBeenCalledOnce();
        expect(opened).toHaveBeenCalledOnce();
    });

    const WEEK = '2026-W52';
    const SHIFT = weeklyShiftFor(WEEK)!;
    const HOME = SHIFT.blueprintId === 'open' ? 'diner' : 'open';
    const ASSISTS = { patience: 1, speed: 0, burn: 2 };

    interface Internals {
        openWeeklyShift(): Promise<void>;
        restartDay(): Promise<void>;
        closeDay(kitchen: KitchenLink): Promise<void>;
        onInit(data: object): void;
        pendingStart?: KitchenSetup;
        pendingWeekly?: { week: string; home: string };
    }

    function weeklyScene(blueprintId: string, record: PmdRestaurantRecord = emptyRestaurantRecord(), gameDay = '2026-12-23') {
        const made = makeScene(blueprintId);
        const cards: WeeklyShiftDialogData[] = [];
        const modes: unknown[] = [];
        const keys: string[] = [];
        const { scene } = made;
        Object.assign(scene as object, {
            leaderDexId: '0004',
            dialogBusy: false,
            serverClock: { gameWeek: () => WEEK, gameDay: () => gameDay, now: () => new Date('2026-12-23T17:00:00Z') },
            records: { load: async () => record, record: () => record },
            dialogService: { open: (_c: unknown, config: { data: WeeklyShiftDialogData }) => (cards.push(config.data), { closed: of(ASSISTS) }) },
            openTitle: vi.fn(async () => undefined),
            endService: vi.fn(),
            enterService: vi.fn(async (_kitchen: unknown, key: string, _tutorial: boolean, weekly: unknown) => {
                keys.push(key);
                modes.push(weekly);
            }),
        });
        return { ...made, internals: scene as unknown as Internals, cards, modes, keys };
    }

    beforeEach(() => vi.spyOn(KitchenLink, 'start').mockReturnValue({} as KitchenLink));
    afterEach(() => vi.restoreAllMocks());

    it('deals the week’s setup whatever the café’s level, palette or daily special', async () => {
        const setups: KitchenSetup[] = [];
        for (const [xp, day] of [[0, '2026-12-23'], [99, '2026-12-24']] as const) {
            const { scene, internals } = weeklyScene(SHIFT.blueprintId, { ...emptyRestaurantRecord(), xp }, day);
            Object.assign(scene, { palette: paletteFor(xp === 0 ? 'tiny-woods' : 'mt-thunder') });
            await internals.openWeeklyShift();
            setups.push(vi.mocked(KitchenLink.start).mock.lastCall![1]);
        }
        expect(setups[0]).toMatchObject({ menu: SHIFT.menu, special: SHIFT.special, species: SHIFT.species, appliances: SHIFT.upgrades, seed: SHIFT.seed, assists: ASSISTS });
        expect(setups[0].run).toBeUndefined();
        expect(setups[1]).toEqual(setups[0]);
    });

    it('is still the Weekly Shift after the room is rebuilt for its layout, and runs on the loopback', async () => {
        const lobby = weeklyScene(HOME);
        await lobby.internals.openWeeklyShift();
        expect(KitchenLink.start).not.toHaveBeenCalled();
        const mode = { week: WEEK, home: HOME };
        expect(lobby.restarts).toEqual([expect.objectContaining({ blueprintId: SHIFT.blueprintId, pendingWeekly: mode })]);

        const rebuilt = weeklyScene(SHIFT.blueprintId);
        rebuilt.internals.onInit(lobby.restarts[0]);
        // The party gave this client another id since: still a room of one.
        Object.assign(rebuilt.scene, { session: { selfId: 'other' } });
        await rebuilt.scene.startService(rebuilt.internals.pendingStart!, { weekly: rebuilt.internals.pendingWeekly });
        expect(vi.mocked(KitchenLink.start).mock.lastCall![2]).toBe(true);
        expect(rebuilt.modes).toEqual([mode]);
        expect(rebuilt.keys).toEqual([`weekly:${WEEK}`]);
    });

    it('restarts as the Weekly Shift, on the same setup', async () => {
        const { internals, modes, keys } = weeklyScene(SHIFT.blueprintId);
        await internals.openWeeklyShift();
        await internals.restartDay();
        const [first, again] = vi.mocked(KitchenLink.start).mock.calls.map(call => call[1]);
        expect(again).toEqual(first);
        expect(modes).toEqual([modes[0], modes[0]]);
        expect(modes[0]).toEqual({ week: WEEK, home: SHIFT.blueprintId });
        expect(keys).toEqual([`weekly:${WEEK}`, `weekly:${WEEK}`]);
    });

    it('settles as the week’s shift, says whether Dev tools touched it, and gives the lent room back', async () => {
        for (const devTouched of [false, true]) {
            const { scene, internals, restarts } = weeklyScene(SHIFT.blueprintId);
            const settled: { key: string; weekly?: WeeklyShiftEnd }[] = [];
            const setup: KitchenSetup = { seed: SHIFT.seed, blueprintId: SHIFT.blueprintId, menu: SHIFT.menu, chefs: [{ peer: 'me', species: '0004' }] };
            const kitchen = { self: 0, isHost: true, state: { ...initKitchen(setup), phase: 'ended' } } as unknown as KitchenLink;
            const opened: { mode: string }[] = [];
            // Never answered: the results must open without it.
            const sendBest = vi.fn(() => {
                expect(settled).toHaveLength(1);
                return new Promise<void>(() => undefined);
            });
            Object.assign(scene, {
                cafeWeekly: { sendBest },
                kitchen,
                serviceKey: `weekly:${WEEK}`,
                weeklyShift: { week: WEEK, home: HOME },
                kitchenSession: { devTouched },
                records: { settle: async (_s: unknown, key: string, weekly?: WeeklyShiftEnd) => (settled.push({ key, weekly }), {}) },
                dialogService: { open: (_c: unknown, config: { data: { mode: string } }) => (opened.push(config.data), { closed: of('continue') }) },
            });
            await internals.closeDay(kitchen);
            expect(settled).toEqual([{ key: `weekly:${WEEK}`, weekly: { week: WEEK, devTouched } }]);
            expect(sendBest).toHaveBeenCalledOnce();
            expect(opened.map(data => data.mode)).toEqual(['weekly']);
            expect(restarts).toEqual([{ blueprintId: HOME, paletteDungeon: 'tiny-woods' }]);
        }
    });
});
