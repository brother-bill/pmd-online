import { TestBed } from '@angular/core/testing';
import type { Mission } from '@singularity/pmd-contracts';
import { DungeonRunService } from '../../../dungeon/services/dungeon-run.service';
import type { MissionOfferCollection } from '../../../multiplayer/services/party-session.service';
import { DUNGEON_REGISTRY } from '../../../../shared/config/dungeon-registry';
import type { RunStartPayload } from '../../../multiplayer/lib/protocol';
import { startPartyRun, type PartyRunStartDeps } from './party-run-start';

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
        // An authored run has none, and the start says nothing.
        run.setContentsSalt(null);
        await startPartyRun(deps(true, {}), DEF.id);
        expect(sent[2].extras.contentsSalt).toBeUndefined();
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
