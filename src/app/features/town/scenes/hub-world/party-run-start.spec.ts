import { TestBed } from '@angular/core/testing';
import type { Mission } from '@singularity/pmd-contracts';
import { DungeonRunService } from '../../../dungeon/services/dungeon-run.service';
import type { MissionOfferCollection } from '../../../multiplayer/services/party-session.service';
import { BALANCE } from '../../../../shared/config/balance.config';
import { DUNGEON_REGISTRY } from '../../../../shared/config/dungeon-registry';
import type { RunStartPayload } from '../../../multiplayer/lib/protocol';
import { RASCAL_CHASE_ID, STORY_RUNS } from '../../../story/config/story-runs.config';
import type { DueStoryBeat } from '../../../story/lib/story-director';
import { GatheringLineService } from '../../services/gathering-line.service';
import { saltExtras, startPartyRun, type PartyRunStartDeps } from './party-run-start';

/**
 * The run's ONE first-clear cap, from the starter's side (doc 55 §4.7,
 * owner 2026-10-05): whoever presses Enter or Resume asks every member, and
 * the run start carries `hostFirstClear` when the starter or ANY member has
 * not cleared the dungeon. The hole this closes: a veteran pressing Enter
 * after an abandon lifted the cap for every other veteran while a newcomer
 * stood beside them (the playtest's Groudon at 112).
 */

const DEF = DUNGEON_REGISTRY[0];

interface Sent {
    dungeonId: string;
    runSeed: number;
    extras: Omit<RunStartPayload, 'dungeonId' | 'runSeed'>;
}

describe('startPartyRun — one first-clear cap per run', () => {
    let run: DungeonRunService;
    let sent: Sent[];

    beforeEach(() => {
        TestBed.configureTestingModule({});
        run = TestBed.inject(DungeonRunService);
        run.startRun(DEF, 4242);
        sent = [];
    });

    afterEach(() => TestBed.resetTestingModule());

    function deps(
        starterCleared: boolean,
        collection: Partial<MissionOfferCollection>,
    ): PartyRunStartDeps {
        return {
            session: {
                supportsPartyVotes: () => true,
                collectMissionOffers: async (_dungeonId: string, mine: Mission[]) => ({
                    offers: [{ peerId: 'me', missions: mine }],
                    membersCleared: true,
                    ...collection,
                }),
                broadcastRunStart: (dungeonId, runSeed, extras) => {
                    sent.push({ dungeonId, runSeed, extras: extras ?? {} });
                },
            },
            answer: {
                acceptedMissions: async () => [],
                isCleared: async dungeonId => {
                    expect(dungeonId).toBe(DEF.id);
                    return starterCleared;
                },
            },
            run,
            chooseStory: async () => undefined,
        };
    }

    it('freezes unsupported-party compatibility and preserves it for late rejoiners', async () => {
        const unsupported = deps(true, {});
        unsupported.session.supportsPartyVotes = () => false;
        await startPartyRun(unsupported, DEF.id);
        expect(run.partyVotesEnabled()).toBe(false);
        expect(sent[0].extras.partyVoteVersion).toBeUndefined();
        expect(run.describeForParty(1)?.partyVoteVersion).toBeUndefined();
        await startPartyRun(deps(true, {}), DEF.id);
        expect(run.partyVotesEnabled()).toBe(true);
        expect(sent[1].extras.partyVoteVersion).toBe(1);
        expect(run.describeForParty(1)?.partyVoteVersion).toBe(1);
    });

    it('carries the starter\'s contents salt on every run, so every member rolls the same items and coats', async () => {
        // A fresh run has its own salt (owner 2026-12-10): it rides the start.
        await startPartyRun(deps(true, {}), DEF.id);
        expect(sent[0].extras.contentsSalt).toBe(run.contentsSalt());
        expect(sent[0].extras.contentsSalt).toBeGreaterThan(0);
        // A resume rolls again, and the start carries the new one.
        run.rerollFloorContents();
        await startPartyRun(deps(true, {}), DEF.id, { floor: 3 });
        expect(sent[1].extras.contentsSalt).toBe(run.contentsSalt());
        expect(sent[1].extras.contentsSalt).toBeGreaterThan(0);
        expect(sent[1].extras.coatSalt).toBeUndefined();
        // A parked run's resume keeps its coats apart (owner 2026-12-19):
        // the start carries that salt too.
        run.setCoatSalt(0x51a7);
        await startPartyRun(deps(true, {}), DEF.id, { floor: 3 });
        expect(sent[2].extras.coatSalt).toBe(0x51a7);
        expect(sent[2].extras.contentsSalt).toBe(run.contentsSalt());
        run.setCoatSalt(null);
        // An authored run has none, and the start says nothing.
        run.setContentsSalt(null);
        await startPartyRun(deps(true, {}), DEF.id);
        expect(sent[3].extras.contentsSalt).toBeUndefined();
        expect(sent[3].extras.coatSalt).toBeUndefined();
    });

    it('settles the floor boosts from the members\' words, then names them in the run start (doc 88 §8, EX-6d)', async () => {
        const offers = [{ leader: 'Kecleon', items: ['kecleon_torc'] }];
        const heard: unknown[] = [];
        await startPartyRun({
            ...deps(true, { floorOffers: offers }),
            settleFloorBoosts: async said => {
                heard.push(said);
                run.setFloorBoosts({ kecleonShop: true });
            },
        }, DEF.id);
        expect(heard).toEqual([offers]);
        expect(sent[0].extras.floorBoosts).toEqual({ kecleonShop: true });
        // A run with none (a rescue settles nothing) says nothing.
        run.setFloorBoosts({});
        await startPartyRun(deps(true, { floorOffers: offers }), DEF.id);
        expect(sent[1].extras).not.toHaveProperty('floorBoosts');
    });

    it('saltExtras names the coat salt only when it is not the contents salt', () => {
        expect(saltExtras({ contentsSalt: () => 5, coatSalt: () => 5 })).toEqual({ contentsSalt: 5 });
        expect(saltExtras({ contentsSalt: () => 5, coatSalt: () => 9 })).toEqual({ contentsSalt: 5, coatSalt: 9 });
        expect(saltExtras({ contentsSalt: () => null, coatSalt: () => null })).toEqual({});
        expect(saltExtras({ contentsSalt: () => 5 })).toEqual({ contentsSalt: 5 });
    });

    it('waits for a fresh run\'s number, then names it with its coats; a resume names the one it was parked with (doc 28 §3.1.4)', async () => {
        const numberKey = '0b6f3c1e-7a51-4f0e-9d63-2f1a1d6c9e02'; // gitleaks:allow (a fixture run number, not a secret)
        let answer!: () => void;
        const runNumber = new Promise<void>(resolve => {
            answer = () => {
                run.setCoatSalt(987654, numberKey);
                resolve();
            };
        });
        const started = startPartyRun({ ...deps(true, {}), runNumber }, DEF.id);
        await new Promise(resolve => setTimeout(resolve));
        expect(sent).toEqual([]);
        answer();
        await started;
        expect(sent[0].extras).toMatchObject({ contentsSalt: run.contentsSalt(), coatSalt: 987654, numberKey });
        run.rerollFloorContents();
        await startPartyRun(deps(true, {}), DEF.id, { floor: 3 });
        expect(sent[1].extras).toMatchObject({ coatSalt: 987654, numberKey });
        // A run without one says nothing of it.
        run.setCoatSalt(null);
        await startPartyRun({ ...deps(true, {}), runNumber: Promise.resolve() }, DEF.id);
        expect(sent[2].extras).not.toHaveProperty('numberKey');
    });

    it('a veteran starter with an uncleared member caps everyone, the starter included', async () => {
        await startPartyRun(deps(true, { membersCleared: false }), DEF.id);

        expect(sent).toHaveLength(1);
        expect(sent[0].extras.hostFirstClear).toBe(true);
        // Latched on the starter's own run too: its dungeon scene reads it.
        expect(run.hostFirstClear()).toBe(true);
    });

    it('an uncleared starter caps everyone even when every member has cleared it', async () => {
        await startPartyRun(deps(false, { membersCleared: true }), DEF.id);

        expect(sent[0].extras.hostFirstClear).toBe(true);
        expect(run.hostFirstClear()).toBe(true);
    });

    it('everyone has cleared it: no cap, and the field is absent rather than false', async () => {
        await startPartyRun(deps(true, { membersCleared: true }), DEF.id);

        expect('hostFirstClear' in sent[0].extras).toBe(false);
        expect(run.hostFirstClear()).toBe(false);
    });

    it('a resume asks again: a veteran resuming with a newcomer keeps the cap', async () => {
        // The parked run keeps no cap (`PmdRunState` has no field), and the
        // last start latched nothing this resume could read back.
        run.setHostFirstClear(false);

        await startPartyRun(deps(true, { membersCleared: false }), DEF.id, { floor: 6 });

        expect(sent[0]).toEqual({
            dungeonId: DEF.id,
            runSeed: 4242,
            extras: expect.objectContaining({ floor: 6, hostFirstClear: true }),
        });
        expect(run.hostFirstClear()).toBe(true);
    });

    it('a resume with everyone cleared lifts a cap the last start carried', async () => {
        run.setHostFirstClear(true);

        await startPartyRun(deps(true, { membersCleared: true }), DEF.id, { floor: 3 });

        expect(sent[0].extras.floor).toBe(3);
        expect('hostFirstClear' in sent[0].extras).toBe(false);
        expect(run.hostFirstClear()).toBe(false);
    });

    it('still broadcasts the negotiated mission plan with the cap', async () => {
        await startPartyRun(deps(true, { membersCleared: false }), DEF.id);

        expect(sent[0].extras.runId).toBe(run.runInstanceId());
        expect(sent[0].extras.missionPlan).toEqual({ dungeonId: DEF.id, entries: [] });
        expect(run.missionPlan()).toEqual({ dungeonId: DEF.id, entries: [] });
    });

    it('carries the boss beat the starter’s save plays, so followers play the same scene (doc 68 §3.8)', async () => {
        const withStory = { ...deps(true, {}), story: { bossBeatAt: async () => 'act2.uxie' } };
        await startPartyRun(withStory, DEF.id);
        expect(sent[0].extras.storyBeat).toBe('act2.uxie');
        expect(run.describeForParty(1)?.storyBeat).toBe('act2.uxie');

        const none = { ...deps(true, {}), story: { bossBeatAt: async () => null } };
        await startPartyRun(none, DEF.id);
        // "None" is said, not left out: a follower must not fall back to its own beat.
        expect(sent[1].extras.storyBeat).toBe('');
        expect(sent[1].extras.storyFloors).toEqual([]);
    });

    it('carries the starter’s mid-run encounters, and drops one once it is settled (doc 70 §8.1)', async () => {
        const story = { bossBeatAt: async () => null, floorBeatsAt: async () => ['act3.corsola-bound'] };
        await startPartyRun({ ...deps(true, {}), story }, DEF.id);
        expect(sent[0].extras.storyFloors).toEqual(['act3.corsola-bound']);
        expect(run.partyStory()?.floors).toEqual(['act3.corsola-bound']);
        expect(run.describeForParty(12)?.storyFloors).toEqual(['act3.corsola-bound']);
        // Freed mid-run: a rejoiner is no longer told to stage it.
        run.settleFloorBeat('act3.corsola-bound');
        expect(run.describeForParty(12)?.storyFloors).toEqual([]);
    });
});

// The square's "Gathering the party…" line (doc 66 §4): held over the
// members' offers, which can take `partyMissionPlanWaitMs`, and down before
// anything after them (the story choice, the run start) happens.
describe('startPartyRun — the gathering line', () => {
    let run: DungeonRunService;

    beforeEach(() => {
        TestBed.configureTestingModule({});
        run = TestBed.inject(DungeonRunService);
        run.startRun(DEF, 4242);
    });

    afterEach(() => TestBed.resetTestingModule());

    function deps(gathering: GatheringLineService, collect: Promise<MissionOfferCollection>, seen: string[]): PartyRunStartDeps {
        return {
            session: {
                supportsPartyVotes: () => true,
                collectMissionOffers: () => collect,
                broadcastRunStart: () => {
                    seen.push(`broadcast, line ${gathering.visible() ? 'up' : 'down'}`);
                },
            },
            answer: { acceptedMissions: async () => [], isCleared: async () => true },
            run,
            gathering,
            chooseStory: async () => undefined,
        };
    }

    it('is held while the offers are collected, and down before the run start goes out', async () => {
        vi.useFakeTimers();
        try {
            const gathering = TestBed.inject(GatheringLineService);
            const during = vi.spyOn(gathering, 'during');
            let answer!: (collection: MissionOfferCollection) => void;
            const collect = new Promise<MissionOfferCollection>(resolve => (answer = resolve));
            const seen: string[] = [];
            const started = startPartyRun(deps(gathering, collect, seen), DEF.id);

            await vi.advanceTimersByTimeAsync(BALANCE.partyMissionPlanWaitMs - 1);
            expect(during).toHaveBeenCalledWith(collect);
            expect(gathering.visible()).toBe(true);

            answer({ offers: [{ peerId: 'me', missions: [] }], membersCleared: true });
            await started;
            expect(seen).toEqual(['broadcast, line down']);
        } finally {
            vi.useRealTimers();
        }
    });

    it('is never raised for a story run, which asks no member for offers', async () => {
        const gathering = TestBed.inject(GatheringLineService);
        const during = vi.spyOn(gathering, 'during');
        await startPartyRun(deps(gathering, new Promise(() => undefined), []), RASCAL_CHASE_ID);
        expect(during).not.toHaveBeenCalled();
    });
});

/**
 * A story run for the party (doc 68 §3.2 item 5b): the same run start as an
 * expedition's, less what a story run never has. No member is asked for
 * missions (the plan is empty) and there is no first-clear cap. `storyBeat`
 * is the run's own beat when it is due on the starter's save, `''` otherwise.
 */
describe('startPartyRun — a story run', () => {
    let run: DungeonRunService;
    let sent: Sent[];
    let asked: string[];

    beforeEach(() => {
        TestBed.configureTestingModule({});
        run = TestBed.inject(DungeonRunService);
        run.startStoryRun(RASCAL_CHASE_ID, 4242);
        sent = [];
        asked = [];
    });

    afterEach(() => TestBed.resetTestingModule());

    function storyDeps(due: boolean): PartyRunStartDeps {
        return {
            session: {
                supportsPartyVotes: () => true,
                collectMissionOffers: async () => {
                    asked.push('offers');
                    return { offers: [], membersCleared: true };
                },
                broadcastRunStart: (dungeonId, runSeed, extras) => {
                    sent.push({ dungeonId, runSeed, extras: extras ?? {} });
                },
            },
            answer: {
                acceptedMissions: async () => {
                    asked.push('accepted');
                    return [];
                },
                isCleared: async () => {
                    asked.push('cleared');
                    return true;
                },
            },
            run,
            story: {
                bossBeatAt: async () => {
                    asked.push('boss-beat');
                    return null;
                },
                dueBeat: async (id: string) => (due ? ({ beat: { id } } as DueStoryBeat) : null),
            },
            chooseStory: async () => undefined,
        };
    }

    it('starts it under its own id with an empty plan, no cap and the run’s beat when it is due', async () => {
        await startPartyRun(storyDeps(true), RASCAL_CHASE_ID);

        expect(asked).toEqual([]);
        expect(sent).toHaveLength(1);
        expect(sent[0]).toMatchObject({ dungeonId: RASCAL_CHASE_ID, runSeed: 4242 });
        expect(sent[0].extras).toMatchObject({
            missionPlan: { dungeonId: RASCAL_CHASE_ID, entries: [] },
            runId: run.runInstanceId(),
            partyVoteVersion: 1,
            storyBeat: STORY_RUNS[RASCAL_CHASE_ID].beat,
            storyFloors: [],
        });
        expect(sent[0].extras.hostFirstClear).toBeUndefined();
        expect(sent[0].extras.floor).toBeUndefined();
        // A rejoiner is told the same run.
        expect(run.describeForParty(2)).toMatchObject({
            dungeonId: RASCAL_CHASE_ID,
            runSeed: 4242,
            floor: 2,
            storyBeat: STORY_RUNS[RASCAL_CHASE_ID].beat,
        });
    });

    it('says "none" when the beat is not due on the starter’s save', async () => {
        await startPartyRun(storyDeps(false), RASCAL_CHASE_ID);

        expect(sent[0].extras.storyBeat).toBe('');
    });

    it('a resume carries the parked floor', async () => {
        await startPartyRun(storyDeps(true), RASCAL_CHASE_ID, { floor: 3 });

        expect(sent[0].extras.floor).toBe(3);
    });
});
