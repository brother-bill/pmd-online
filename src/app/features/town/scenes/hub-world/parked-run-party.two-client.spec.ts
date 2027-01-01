import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// The scene's module graph wraps a Phaser emitter at import: the ONE shared factory.
vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);

import { createEnvironmentInjector, EnvironmentInjector } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { NEVER } from 'rxjs';

import { HubWorldScene } from './hub-world.scene';
import { NO_TURN } from '../../../../../testing/turn-credentials.fixture';
import { useRescueShortcuts } from '../../../../../testing/rescue-shortcuts-switch';
import type { PmdRunState } from '../../../../core/services/database/database.service';
import { SaveService } from '../../../../core/services/save/save.service';
import { BALANCE } from '../../../../shared/config/balance.config';
import { getDungeonById } from '../../../../shared/config/dungeon-registry';
import { PIT_ID } from '../../../../shared/config/pit-config';
import { RAID_ID } from '../../../../shared/config/raid-config';
import { RASCAL_CHASE_ID } from '../../../story/config/story-runs.config';
import { BossFloor } from '../../../dungeon/scenes/boss-floor';
import { ShortcutParty } from '../../../dungeon/scenes/shortcut-party';
import { DungeonRunService } from '../../../dungeon/services/dungeon-run.service';
import type { joinRoom } from '../../../multiplayer/lib/room-transport';
import { MISSION_PLAN_ANSWERS } from '../../../multiplayer/services/mission-plan-answer';
import { PartyRejoinService } from '../../../multiplayer/services/party-rejoin.service';
import { JOIN_ROOM, PartySessionService } from '../../../multiplayer/services/party-session.service';
import { PartyVoteService } from '../../../multiplayer/services/party-vote.service';
import { TurnCredentialsService } from '../../../multiplayer/services/turn-credentials.service';

/**
 * Members who left a run together and each take it up again from their own
 * expedition board, on the page they left it on (doc 105 §7): one run again,
 * under one id, so every vote named by the run reaches everybody.
 *
 * Each member is the REAL party session, rejoin service, run service and vote
 * service, over a bus that delivers as JSON after `LATENCY` in the order sent,
 * and the square's own launches (`HubWorldScene.launchFrozen*`,
 * `launchStoryRun`, `followPartyRun`, `onPartyRunStart`). Stood in for: the
 * save, and the dungeon scene, which here only says where the member went.
 */

const DEF = getDungeonById('dusk-forest')!;
const SEED = 7919;
const FLOOR = 12;
const LATENCY = 40;
const WEEK = { weekKey: '2026-W52', raid: { boss: 'Rayquaza', dexNo: 384, sourceDungeonId: DEF.id }, source: 'local' };

type Call = (...args: unknown[]) => Promise<unknown>;
interface Action { onMessage?: (payload: unknown, context: { peerId: string }) => void }
interface Room { peerId: string; actions: Map<string, Action>; left: boolean; onPeerJoin?: (id: string) => void; onPeerLeave?: (id: string) => void }

function bus() {
    const rooms: Room[] = [];
    const reaches = (from: Room, to: Room) => from !== to && !from.left && !to.left;
    const join = (() => {
        const room: Room = { peerId: `peer-${rooms.length}`, actions: new Map(), left: false };
        rooms.push(room);
        return {
            makeAction: (name: string) => {
                const action: Action & { send: unknown } = {
                    send: async (payload: unknown, options?: { target: string }) => {
                        const wire = JSON.stringify(payload);
                        for (const to of rooms.filter(other => reaches(room, other) && (!options || options.target === other.peerId))) {
                            setTimeout(() => {
                                if (reaches(room, to)) to.actions.get(name)?.onMessage?.(JSON.parse(wire), { peerId: room.peerId });
                            }, LATENCY);
                        }
                    },
                };
                room.actions.set(name, action);
                return action;
            },
            getPeers: () => Object.fromEntries(rooms.filter(other => reaches(room, other)).map(other => [other.peerId, {}])),
            leave: async () => {
                const others = rooms.filter(other => reaches(room, other));
                room.left = true;
                for (const other of others) other.onPeerLeave?.(room.peerId);
            },
            set onPeerJoin(handler: (id: string) => void) { room.onPeerJoin = handler; },
            set onPeerLeave(handler: (id: string) => void) { room.onPeerLeave = handler; },
        };
    }) as unknown as typeof joinRoom;
    const link = () => {
        for (const room of rooms) for (const other of rooms) if (reaches(room, other)) room.onPeerJoin?.(other.peerId);
    };
    return { join, link };
}

const row = (over: Partial<PmdRunState> = {}): PmdRunState => ({
    id: DEF.id, dungeonId: DEF.id, runSeed: SEED, floorNumber: FLOOR, belly: 70, inventory: [], status: 'active',
    coatSalt: 4242, updatedAt: '2026-12-26T00:00:00.000Z', ...over,
});

interface Member {
    readonly id: string;
    readonly run: DungeonRunService;
    readonly session: PartySessionService;
    readonly vote: PartyVoteService;
    /** The floor of each dungeon entry. */
    readonly entered: number[];
    /** Resume, pressed on this member's own board. */
    resume(state?: PmdRunState, rescued?: boolean): Promise<unknown>;
    /** The bag's message on the way out of town, read until this is called. */
    readBag(): void;
}

describe('a run taken up again from several boards', () => {
    useRescueShortcuts(true);
    const injectors: EnvironmentInjector[] = [];
    let net: ReturnType<typeof bus>;

    beforeEach(() => {
        vi.useFakeTimers();
        net = bus();
        TestBed.configureTestingModule({ providers: [
            { provide: TurnCredentialsService, useValue: NO_TURN },
            { provide: JOIN_ROOM, useValue: net.join },
            { provide: SaveService, useValue: {
                profileChanges: () => NEVER,
                getProfile: async () => ({ teamName: 'Team', rankPoints: 0 }),
                getLeader: async () => ({ species: 'Pikachu' }),
            } },
        ] });
    });
    afterEach(async () => {
        await Promise.all(injectors.map(injector => injector.get(PartySessionService).leaveParty()));
        injectors.splice(0).forEach(injector => injector.destroy());
        vi.clearAllTimers();
        vi.useRealTimers();
    });

    /** A party in the square, each on the page they left the run on, with its row parked. */
    async function party(count: number, state = row(), options: { slowBag?: number } = {}): Promise<Member[]> {
        const members: Member[] = [];
        for (let i = 0; i < count; i++) {
            const id = `peer-${injectors.length}`;
            const injector = createEnvironmentInjector([
                DungeonRunService, PartySessionService, PartyRejoinService, PartyVoteService,
                { provide: MISSION_PLAN_ANSWERS, useValue: { answer: async () => ({ missions: [], cleared: true }) } },
            ], TestBed.inject(EnvironmentInjector));
            injectors.push(injector);
            const session = injector.get(PartySessionService);
            Object.defineProperty(session, 'selfId', { value: id });
            await session.joinParty('ABCDEF', i === 0 ? 'create' : 'join');
            injector.get(PartyRejoinService).start();
            const run = injector.get(DungeonRunService);
            run.notePartyPresence(true);
            if (state.dungeonId === PIT_ID) run.startPitRun(state.runSeed);
            else if (state.dungeonId === RAID_ID) run.startRaidRun(WEEK as Parameters<DungeonRunService['startRaidRun']>[0], state.runSeed);
            else if (state.dungeonId === RASCAL_CHASE_ID) run.startStoryRun(RASCAL_CHASE_ID, state.runSeed);
            else run.startRun(DEF, state.runSeed);
            run.endRun();
            expect(run.leftThisSession(state.dungeonId, state.runSeed)).toBe(true);

            const entered: number[] = [];
            let bagRead: () => void = () => undefined;
            const reading = i === options.slowBag ? new Promise<void>(resolve => (bagRead = resolve)) : Promise.resolve();
            const hub = Object.assign(Object.create(HubWorldScene.prototype) as object, {
                run, session,
                hubVisitId: 1,
                scene: { isActive: () => entered.length === 0 },
                crashReports: { reportRejection: () => (error: unknown) => { throw error; } },
                rejoin: injector.get(PartyRejoinService),
                gatheringLine: { during: (work: Promise<unknown>) => work },
                db: { listRunStates: async () => [{ ...state }] },
                // Every member of another rank: the run has one, the starter's
                save: { getProfile: async () => ({ rankPoints: i * 5_000 }) }, townRecords: { dungeonClears: async () => 0 },
                missionPlanAnswer: { acceptedMissions: async () => [], isCleared: async () => true },
                storyDirector: { bossBeatAt: async () => null, floorBeatsAt: async () => [] },
                raidSchedule: { resolve: async () => WEEK },
                pitPartyReady: async () => true,
                settleTrialPaid: async () => undefined,
                settleFloorBoosts: async () => undefined,
                packForRun: () => reading,
                runDisplayName: (dungeonId: string) => dungeonId,
                storyText: (key: string) => key,
                closeGateUi: () => undefined,
                // Another expedition there: stay behind
                dialogService: { confirm: async () => false },
                signalCarriedRescues: () => undefined,
                changeScene: async () => {
                    entered.push(run.peekResumeFloor());
                    session.onRunStart = undefined;
                    session.updateLocalStatus({ location: 'dungeon', floor: run.peekResumeFloor() });
                },
            });
            const call = (name: string, ...args: unknown[]) =>
                (HubWorldScene.prototype as unknown as Record<string, Call>)[name].call(hub, ...args);
            session.onRunStart = payload => void call('onPartyRunStart', payload);
            members.push({
                id, run, session, entered,
                vote: injector.get(PartyVoteService),
                readBag: () => bagRead(),
                resume: (parked = state, rescued = false) =>
                    parked.dungeonId === PIT_ID ? call('launchFrozenPit', parked)
                        : parked.dungeonId === RAID_ID ? call('launchFrozenRaid', parked)
                            : parked.dungeonId === RASCAL_CHASE_ID ? call('launchStoryRun', RASCAL_CHASE_ID, parked)
                                : call('launchFrozenRun', DEF, parked, rescued),
            });
        }
        net.link();
        await vi.advanceTimersByTimeAsync(1_000);
        return members;
    }

    /** What a member must share with the party: the id every vote is named by, and what its rules are worked out from. */
    const shared = ({ run }: Member) => {
        const told = run.describeForParty(FLOOR)!;
        return { runId: told.runId, contentsSalt: told.contentsSalt, coatSalt: told.coatSalt, plan: told.missionPlan, shortcuts: told.shortcuts };
    };
    const settle = () => vi.advanceTimersByTimeAsync(2_000);

    function expectOneRun(members: readonly Member[]): void {
        for (const member of members) {
            expect(member.entered, `${member.id} goes in once`).toEqual([FLOOR]);
            expect(shared(member), member.id).toEqual(shared(members[0]));
        }
    }

    const KINDS: [string, PmdRunState][] = [
        ['an expedition', row()],
        ['the Pit', row({ id: PIT_ID, dungeonId: PIT_ID, mode: 'pit' })],
        ['a raid', row({ id: RAID_ID, dungeonId: RAID_ID, raidWeekKey: WEEK.weekKey })],
    ];

    it.each(KINDS)('%s: one after the other, the second goes with the first', async (_name, state) => {
        const members = await party(2, state);
        for (const member of members) {
            void member.resume();
            await settle();
        }
        expectOneRun(members);
        expect(members[1].run.isFollowingParty()).toBe(true);
    });

    it.each(KINDS)('%s: both at the same moment, and exactly one gives way', async (_name, state) => {
        const members = await party(2, state);
        for (const member of members) void member.resume();
        await settle();
        expectOneRun(members);
        expect(members.filter(member => member.run.isFollowingParty())).toHaveLength(1);
    });

    it('a story run comes back as one too, on its own floor', async () => {
        const members = await party(2, row({ id: RASCAL_CHASE_ID, dungeonId: RASCAL_CHASE_ID, floorNumber: 2 }));
        for (const member of members) void member.resume();
        await settle();
        expect(members.map(member => member.entered)).toEqual([[2], [2]]);
        expect(members[1].run.runInstanceId()).toBe(members[0].run.runInstanceId());
    });

    it('at any gap between two presses, and with three players', async () => {
        for (let gap = 0; gap <= LATENCY * 8; gap += LATENCY / 2) {
            const members = await party(3);
            void members[2].resume();
            await vi.advanceTimersByTimeAsync(gap);
            void members[0].resume();
            void members[1].resume();
            await settle();
            expect(members.map(member => member.entered), `a gap of ${gap} ms`).toEqual([[FLOOR], [FLOOR], [FLOOR]]);
            expectOneRun(members);
            await Promise.all(members.map(member => member.session.leaveParty()));
        }
    });

    it('one who is still reading about their bag goes with the one who set out meanwhile', async () => {
        const members = await party(2, row(), { slowBag: 0 });
        void members[0].resume();
        await settle();
        void members[1].resume();
        await settle();
        expect(members.map(member => member.entered)).toEqual([[], [FLOOR]]);
        members[0].readBag();
        await settle();
        expectOneRun(members);
    });

    it('a player whose teammates are in town sets out at once', async () => {
        const [host] = await party(3);
        void host.resume();
        // One round trip to ask, one for the jobs, one after the start is out
        await vi.advanceTimersByTimeAsync(LATENCY * 6);
        expect(host.entered).toEqual([FLOOR]);
    });

    it('goes with nobody who is in another run of that dungeon', async () => {
        const [host, other] = await party(2);
        void other.resume(row({ runSeed: 99 }));
        await settle();
        void host.resume();
        await settle();
        expect(host.run.runSeed()).toBe(SEED);
        expect(host.run.isFollowingParty()).toBe(false);
    });

    it('a rescued team comes back rested with the party, and their share of the floors counts from their own', async () => {
        const [host, guest] = await party(2);
        void host.resume();
        await settle();
        void guest.resume(row(), true);
        await settle();
        expectOneRun([host, guest]);
        guest.run.notePresentOnFloor(FLOOR);
        expect(guest.run.storyTally(FLOOR)).toEqual({ done: 1, total: 1 });
        expect(guest.run.consumeResume()).toMatchObject({ floor: FLOOR, rescued: true });
    });

    describe('every vote named by the run reaches both', () => {
        async function bothBack(): Promise<Member[]> {
            const members = await party(2);
            for (const member of members) {
                void member.resume();
                await settle();
            }
            expectOneRun(members);
            return members;
        }

        it('a shortcut at the stairs', async () => {
            const members = await bothBack();
            const ids = members.map(member => member.id);
            const asked: string[] = [];
            const left: string[] = [];
            const parties = members.map(({ id, run, vote }) => {
                const shortcut = new ShortcutParty({
                    vote,
                    sync: { partyExit: () => ({}), partyLeavesTogether: () => false, askToLeave: () => undefined, currentHostId: () => ids[0] },
                    active: () => true, selfId: () => id, runId: () => run.runInstanceId(), floor: () => FLOOR,
                    members: () => ids.filter(other => other !== id), down: () => false, stairsVoteOpen: () => false,
                    own: async () => ({ mayHave: true, landing: 30 }),
                    ask: () => { asked.push(id); return { ref: { close: () => undefined }, answer: Promise.resolve(true) }; },
                    say: () => undefined, takeStairs: () => undefined,
                    leave: (landing: number) => void left.push(`${id} B${landing}F`),
                    disagrees: () => undefined,
                } as unknown as ConstructorParameters<typeof ShortcutParty>[0]);
                vote.onQuestion = (voteId, _option, from) => shortcut.hear(voteId, from);
                return shortcut;
            });
            parties[0].propose(30);
            await settle();
            expect(asked).toEqual([ids[1]]);
            expect(left.sort()).toEqual(ids.map(id => `${id} B30F`));
        });

        it('a boss scene\'s question', async () => {
            const members = await bothBack();
            const ids = members.map(member => member.id);
            const answers = members.map(({ run, session, vote }, i) => {
                const boss = Object.assign(Object.create(BossFloor.prototype) as object, { host: {
                    run, session, partyVote: vote, player: {},
                    stage: { scene: { isActive: () => true } },
                    dungeonTurnStore: { floorNumber: () => FLOOR },
                    floorSync: { floorHostCandidates: () => ids, currentHostId: () => ids[0] },
                    buildDungeonStoryScript: async () => ({ choice: () => ({ choice: { options: [] } }), t: (key: string) => key }),
                    storySay: { say: async ([line]: { choice: { party: { choose(option: string): void } } }[]) => line.choice.party.choose(i === 0 ? 'fight' : 'pass') },
                } });
                return (BossFloor.prototype as unknown as Record<string, Call>)['bossPartyChoice'].call(boss, {
                    step: 'ask', promptKey: 'p', optionKeys: ['fight', 'pass'], tieBreak: 'pass',
                });
            });
            await settle();
            // One each: the tie-break is what both read, where a vote of one is that player's own pick
            expect(await Promise.all(answers)).toEqual(['pass', 'pass']);
        });
    });

    it('waits no longer than its bound for a teammate who never answers', async () => {
        const [host, silent] = await party(2);
        silent.session.onWhereRequest = undefined;
        void host.resume();
        await vi.advanceTimersByTimeAsync(BALANCE.partyResumeAskMs * 2 + 1_000);
        expect(host.entered).toEqual([FLOOR]);
    });
});
