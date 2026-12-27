import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// The scene's module graph wraps a Phaser emitter at import: the ONE shared factory.
vi.mock('phaser', async () =>
    (await import('../../../../testing/phaser.mock')).phaserModuleMock(),
);

import { TestBed } from '@angular/core/testing';

import { DungeonScene } from './dungeon.scene';
import { DungeonStateManager } from '../lib/dungeon-state';
import { layShopWares } from '../lib/floor-dressing';
import { DungeonTurnStore } from '../lib/turn-system/dungeon-turn.store';
import { DungeonRunService } from '../services/dungeon-run.service';
import { parseRunStart } from '../../multiplayer/lib/parse';
import type { RunStartPayload } from '../../multiplayer/lib/protocol';
import { HubWorldScene } from '../../town/scenes/hub-world/hub-world.scene';
import { startPartyRun, type PartyRunStartDeps } from '../../town/scenes/hub-world/party-run-start';
import type { PmdRunState } from '../../../core/services/database/database.service';
import { BALANCE } from '../../../shared/config/balance.config';
import { getDungeonById } from '../../../shared/config/dungeon-registry';
import { PIT_ID } from '../../../shared/config/pit-config';
import { RAID_FLOORS, RAID_ID } from '../../../shared/config/raid-config';
import { TrapType } from '../../../shared/config/trap-table';
import type { Tile } from '../../../shared/lib/floor-generator';
import { NEUTRAL_LOOT_KEY } from '../../../shared/lib/items/floor-loot-pool';
import { resetGameplayRng, seedGameplayRng } from '../../../shared/lib/util/rng';
import { useRescueShortcuts } from '../../../../testing/rescue-shortcuts-switch';

/**
 * A party that takes a parked run up again stands on ONE floor, as short as
 * the run left it (owner 2026-12-23: "need to make sure people can't
 * duplicate"). Only the member who pressed Resume had the record; everybody
 * else built the floor full, and the host granted their claims on it.
 *
 * The town's own launches and `followPartyRun`, the run start through
 * `parseRunStart` as JSON, the real run service, and the scene's own
 * `initTurnSystem` up to the bag; the floor is built on the contents seed the
 * member was told.
 */

const DEF = getDungeonById('mt-thunder')!;
const SEED = 7919;
const FLOOR = 4;
const SIZE = 14;
const ITEMS = ['2,2', '4,2', '6,2'];
const TRAP = { x: 2, y: 5 };
const STOP = new Error('far enough: the bag comes next');

const inShop = (x: number, y: number) => x >= 8 && x <= 11 && y >= 4 && y <= 8;
const tiles = (): Tile[][] => Array.from({ length: SIZE }, (_, x) =>
    Array.from({ length: SIZE }, (__, y) => ({
        terrain_flags: { terrain_type: 1, f_in_kecleon_shop: inShop(x, y) },
        spawn_or_visibility_flags: { f_item: ITEMS.includes(`${x},${y}`) },
    } as unknown as Tile)));

const row = (over: Partial<PmdRunState> = {}): PmdRunState => ({
    id: DEF.id,
    dungeonId: DEF.id,
    runSeed: SEED,
    floorNumber: FLOOR,
    belly: 70,
    inventory: [],
    status: 'active',
    coatSalt: 4242,
    lootedTiles: ['2,2', 'room@3,3', 'shelf:2'],
    trapUses: { [`${TRAP.x},${TRAP.y}`]: 2 },
    updatedAt: '2026-12-23T00:00:00.000Z',
    ...over,
});

const newRun = () => TestBed.runInInjectionContext(() => new DungeonRunService());

/** One member in the square: its run service, its parked runs, and what it broadcast. */
function member(parked: PmdRunState[] = []) {
    const run = newRun();
    const sent: RunStartPayload[] = [];
    const session = {
        isActive: () => true,
        hasCompany: () => true,
        supportsPartyVotes: () => true,
        namesOnOtherPitFloors: () => [],
        collectMissionOffers: async () => ({ offers: [], membersCleared: true }),
        broadcastRunStart: (dungeonId: string, runSeed: number, extras: object) => {
            // Over the wire, and through the receiver's validator
            const heard = parseRunStart(JSON.parse(JSON.stringify({ dungeonId, runSeed, ...extras })));
            expect(heard).not.toBeNull();
            sent.push(heard!);
        },
    };
    const deps: PartyRunStartDeps = {
        session: session as unknown as PartyRunStartDeps['session'],
        answer: { acceptedMissions: async () => [], isCleared: async () => true },
        run,
        chooseStory: async () => undefined,
        story: { bossBeatAt: async () => null, floorBeatsAt: async () => ['act4.lost-and-found'] },
        shortcutRank: async () => (BALANCE.rescueShortcuts.enabled ? 7 : null),
    };
    const hub = Object.assign(Object.create(HubWorldScene.prototype) as object, {
        bagExtras: { moveOnSetOut: async () => undefined },
        run,
        session,
        db: { listRunStates: async () => parked },
        storyDirector: { bossBeatAt: async () => null },
        raidSchedule: { resolve: async () => ({
            weekKey: '2026-W52', raid: { boss: 'Rayquaza', dexNo: 384, sourceDungeonId: DEF.id }, source: 'local',
        }) },
        gatheringLine: { during: (work: Promise<unknown>) => work },
        rejoin: { partyInRun: async () => null },
        settleFloorBoosts: async () => undefined,
        pitPartyReady: async () => true,
        startPartyRun: (id: string, resume?: Parameters<typeof startPartyRun>[2]) => startPartyRun(deps, id, resume),
        runDisplayName: () => 'Mt. Thunder',
        closeGateUi: () => undefined,
        signalCarriedRescues: () => undefined,
        changeScene: async () => undefined,
    });
    const call = (name: string, ...args: unknown[]) =>
        (HubWorldScene.prototype as unknown as Record<string, (...a: unknown[]) => Promise<unknown>>)[name].call(hub, ...args);
    return {
        run,
        async resume(state: PmdRunState): Promise<RunStartPayload> {
            if (state.dungeonId === PIT_ID) await call('launchFrozenPit', state);
            else if (state.dungeonId === RAID_ID) await call('launchFrozenRaid', state);
            else await call('launchFrozenRun', DEF, state);
            expect(sent).toHaveLength(1);
            return sent[0];
        },
        async follow(start: RunStartPayload, inProgress = false) {
            expect(await call('followPartyRun', start, inProgress)).toBeNull();
        },
    };
}

/** The first floor of `run`, built and entered by the scene: what lies on it, and the record its next park writes. */
async function enter(run: DungeonRunService) {
    const floor = run.peekResumeFloor();
    const contentsSeed = run.floorContentsSeed(floor);
    const state = new DungeonStateManager();
    seedGameplayRng(1);
    state.processGenerationResult(tiles(), NEUTRAL_LOOT_KEY);
    state.rerollFloorItems(contentsSeed, NEUTRAL_LOOT_KEY);
    layShopWares(state, contentsSeed, 10);
    state.setTrapAt(TRAP.x, TRAP.y, TrapType.Summon);

    const store = TestBed.runInInjectionContext(() => new DungeonTurnStore());
    const inert: unknown = new Proxy(function inertFn() { /* inert */ }, {
        get: (_t, key) => (key === 'then' ? undefined : key === Symbol.toPrimitive ? () => '' : inert),
        apply: () => inert,
    });
    const own = Object.assign(Object.create(DungeonScene.prototype) as object, {
        run,
        dungeonTurnStore: store,
        dungeonState: state,
        player: {},
        leaderEntry: undefined,
        pendingVitalsRestore: null,
        turnsOnFloorCarry: undefined,
        guardSavedRun: async () => null,
        redrawFloorItems: () => undefined,
        drawVisibleTraps: () => undefined,
        runDungeonName: () => 'Mt. Thunder',
        carryBagIn: () => { throw STOP; },
    });
    const scene = new Proxy(own, { get: (t, key, r) => (key in t ? Reflect.get(t, key, r) : inert) });
    await expect(
        (DungeonScene.prototype as unknown as { initTurnSystem(...a: unknown[]): Promise<void> }).initTurnSystem.call(scene, 4, 4, true),
    ).rejects.toBe(STOP);
    expect(store.floorNumber()).toBe(floor);

    const items = state.getItemLocations().map(item => `${item.x},${item.y} ${item.itemKey} x${item.count}`).sort();
    return {
        floor,
        items,
        loose: items.map(item => item.split(' ')[0]).filter(at => !inShop(Number(at.split(',')[0]), Number(at.split(',')[1]))),
        wares: items.filter(item => inShop(Number(item.split(',')[0]), Number(item.split(' ')[0].split(',')[1]))).length,
        trapArmed: state.getTileStateAt(TRAP.x, TRAP.y)?.hasTrap !== undefined,
        record: state.getLootedTiles().sort(),
    };
}

beforeEach(() => TestBed.configureTestingModule({}));
afterEach(() => resetGameplayRng());

describe('a Pit floor whose mini boss already fell (doc 103 §6)', () => {
    const miniSwitch: { enabled: boolean } = BALANCE.pitMiniBoss;
    const shipped = miniSwitch.enabled;
    beforeEach(() => { miniSwitch.enabled = true; });
    afterEach(() => { miniSwitch.enabled = shipped; });
    // Only a run in the order of a day has mini bosses
    const pitOrder = { pitDay: '2027-01-04', pitRule: 1 };
    const pit = (over: Partial<PmdRunState> = {}) => row({ id: PIT_ID, dungeonId: PIT_ID, floorNumber: 10, pitOrder, ...over });

    it('is down for everybody the resume brings, and for whoever joins later', async () => {
        const host = member();
        const start = await host.resume(pit({ bossTakenFloor: 10 }));
        expect(start.miniBossDown).toBe(true);
        // With no copy of the run, and with one from before it fell
        for (const guest of [member(), member([pit()]), member([pit({ floorNumber: 9 })])]) {
            await guest.follow(start);
            expect(guest.run.miniBossDown(10)).toBe(true);
        }
        const late = member();
        await late.follow(parseRunStart(JSON.parse(JSON.stringify(host.run.describeForParty(10))))!, true);
        expect(late.run.miniBossDown(10)).toBe(true);
        // The next one is still to be beaten
        expect(host.run.describeForParty(20)).not.toHaveProperty('miniBossDown');
        expect(late.run.miniBossDown(20)).toBe(false);
    });

    it('says nothing of one that stands, of a trial already paid, or with the switch off', async () => {
        for (const over of [{}, { floorNumber: 50, bossTakenFloor: 50 }, { floorNumber: 20, bossTakenFloor: 10 }]) {
            expect(await member().resume(pit(over))).not.toHaveProperty('miniBossDown');
        }
        miniSwitch.enabled = false;
        expect(await member().resume(pit({ bossTakenFloor: 10 }))).not.toHaveProperty('miniBossDown');
    });
});

describe('the party\'s shortcuts (doc 105 §7)', () => {
    const TOLD = { skipped: 11, landing: 30 };
    const parked = (over: Partial<PmdRunState> = {}) => row({ floorNumber: 33, shortcuts: TOLD, ...over });
    const knows = (run: DungeonRunService) => ({ word: run.shortcutWord(), skipped: run.floorsSkipped(), landing: run.shortcutLanding() });
    const EVERYBODY = { word: { rankTier: 7, storyBeats: ['act4.lost-and-found'] }, ...TOLD };
    const wire = (start: RunStartPayload | null) => parseRunStart(JSON.parse(JSON.stringify(start)))!;

    describe('with the switch on', () => {
        useRescueShortcuts(true);

        it('a resumed run says what its parked row holds, and every member works from the same', async () => {
            const host = member();
            const start = await host.resume(parked());
            expect(start.shortcuts).toEqual({ rankTier: 7, ...TOLD });
            expect(knows(host.run)).toEqual(EVERYBODY);
            // No copy of the run, the same copy, and one from before the shortcut
            for (const guest of [member(), member([parked()]), member([row({ floorNumber: 18 })])]) {
                await guest.follow(start);
                if (guest.run.hasResume()) expect(guest.run.peekResumeFloor()).toBe(start.floor);
                expect(knows(guest.run)).toEqual(EVERYBODY);
            }
        });

        it('a late joiner and a member who reloads meet the same, told by any of them', async () => {
            const host = member();
            const guest = member();
            await guest.follow(await host.resume(row({ floorNumber: 18 })));
            for (const { run } of [host, guest]) run.noteShortcut(18, 30);
            for (const { run } of [host, guest]) {
                const told = wire(run.describeForParty(31));
                expect(told.shortcuts).toEqual({ rankTier: 7, ...TOLD });
                const late = member();
                await late.follow(told, true);
                expect(knows(late.run)).toEqual(EVERYBODY);
                // Reloaded on the floor above the shortcut, and one below it
                for (const own of [row({ floorNumber: 18 }), parked({ floorNumber: 30 })]) {
                    const back = member([own]);
                    await back.follow(told, true);
                    expect(knows(back.run)).toEqual(EVERYBODY);
                }
            }
        });

        it('the floors the party skipped meanwhile cost a café meal nothing', async () => {
            const host = member();
            await host.resume(row({ floorNumber: 18 }));
            host.run.noteShortcut(18, 30);
            const meal = { dish: 'steak', floorsLeft: 4 } as NonNullable<PmdRunState['cafeMeal']>;
            const back = member([row({ floorNumber: 18, cafeMeal: meal })]);
            // B18F to B31F with 11 skipped: two floors walked
            await back.follow(wire(host.run.describeForParty(31)), true);
            expect(back.run.cafeMealOn(31)?.floorsLeft).toBe(2);
        });

        it('a starter on an older build says nothing: no shortcuts, and our own count stands', async () => {
            const { shortcuts: _shortcuts, ...older } = await member().resume(parked());
            const guest = member([parked()]);
            await guest.follow(older);
            expect(knows(guest.run)).toEqual({ word: null, ...TOLD });
            expect(guest.run.describeForParty(33)).not.toHaveProperty('shortcuts');
        });
    });

    describe('with the switch off', () => {
        useRescueShortcuts(false);

        it('the run start and the answer say nothing', async () => {
            const host = member();
            expect(await host.resume(parked())).not.toHaveProperty('shortcuts');
            expect(host.run.describeForParty(33)).not.toHaveProperty('shortcuts');
        });
    });
});

describe('a party that resumes a parked run together', () => {
    it('builds every member\'s floor from the record of the one who resumed it', async () => {
        const host = member();
        const start = await host.resume(row());
        const guests = [
            // No copy of the run; the same copy; an older one, and one on the boss arena above it
            member(),
            member([row()]),
            member([row({ lootedTiles: [], trapUses: {} })]),
            member([row({ floorNumber: FLOOR + 1, lootedTiles: ['6,2'] })]),
        ];
        const hosts = await enter(host.run);
        expect(hosts).toMatchObject({ floor: FLOOR, loose: ['4,2', '6,2'], wares: 2, trapArmed: false });
        for (const guest of guests) {
            await guest.follow(start);
            expect(await enter(guest.run)).toEqual(hosts);
        }
    });

    it('and a member who joins that floor late, told by any of them', async () => {
        const host = member();
        const start = await host.resume(row());
        const guest = member();
        await guest.follow(start);
        const hosts = await enter(host.run);
        for (const answer of [host.run, guest.run]) {
            const told = parseRunStart(JSON.parse(JSON.stringify(answer.describeForParty(FLOOR))))!;
            const late = member();
            await late.follow(told, true);
            expect(await enter(late.run)).toEqual(hosts);
            // The next floor is new ground
            expect(answer.describeForParty(FLOOR + 1)).not.toHaveProperty('floorTaken');
        }
    });

    it('on the first floor, which the run start does not name to a late joiner', async () => {
        const host = member();
        const start = await host.resume(row({ floorNumber: 1 }));
        const hosts = await enter(host.run);
        expect(hosts.loose).toEqual(['4,2', '6,2']);
        const guest = member();
        await guest.follow(start);
        expect(await enter(guest.run)).toEqual(hosts);
        const late = member();
        await late.follow(host.run.describeForParty(1)!, true);
        expect(await enter(late.run)).toEqual(hosts);
    });

    it.each([PIT_ID, RAID_ID])('in %s too', async id => {
        const host = member();
        const start = await host.resume(row({ id, dungeonId: id }));
        const hosts = await enter(host.run);
        expect(hosts).toMatchObject({ loose: ['4,2', '6,2'], wares: 2 });
        const guest = member();
        await guest.follow(start);
        expect(await enter(guest.run)).toEqual(hosts);
    });

    it('a raid parked in its arena brings everybody back to the floor above it', async () => {
        const host = member();
        const start = await host.resume(row({ id: RAID_ID, dungeonId: RAID_ID, floorNumber: RAID_FLOORS + 1 }));
        expect(start.floor).toBe(RAID_FLOORS);
        const guest = member();
        await guest.follow(start);
        expect(await enter(guest.run)).toEqual(await enter(host.run));
    });

    it('a member keeps what they bought off the bazaar\'s shelf, which nobody else is told', async () => {
        const host = member();
        const start = await host.resume(row({ lootedTiles: ['2,2', 'bazaar-sold:3'] }));
        expect(start.floorTaken?.lootedTiles).toEqual(['2,2']);
        const guest = member([row({ lootedTiles: ['4,2', 'bazaar-sold:1'] })]);
        await guest.follow(start);
        expect((await enter(guest.run)).record).toEqual(['2,2', 'bazaar-sold:1']);
        expect((await enter(host.run)).record).toEqual(['2,2', 'bazaar-sold:3']);
    });

    it('a starter on an older build says nothing, and each member has its own record as before', async () => {
        const { floorTaken: _record, ...old } = await member().resume(row());
        const holder = member([row({ lootedTiles: ['6,2'], trapUses: {} })]);
        await holder.follow(old);
        expect(await enter(holder.run)).toMatchObject({ loose: ['2,2', '4,2'], trapArmed: true });
        const other = member();
        await other.follow(old);
        expect(await enter(other.run)).toMatchObject({ loose: ITEMS, trapArmed: true });
    });

    it('a row parked before the record says nothing either, and a fresh run has none', async () => {
        const start = await member().resume(row({ lootedTiles: undefined, trapUses: undefined }));
        expect(start).not.toHaveProperty('floorTaken');
        const fresh = newRun();
        fresh.startRun(DEF, SEED);
        fresh.setFloorTaken(FLOOR, { lootedTiles: ['2,2'], trapUses: {} });
        fresh.startRun(DEF, SEED);
        expect(fresh.floorTakenOn(FLOOR)).toBeNull();
    });
});
