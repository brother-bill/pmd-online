import { TestBed } from '@angular/core/testing';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Mission } from '@singularity/pmd-contracts';
import type { ConfirmData } from '../../../shared/components/dialog/confirm-dialog/confirm-dialog.component';
import { DungeonScene } from './dungeon.scene';
import { DungeonTurnStore } from '../lib/turn-system/dungeon-turn.store';

/**
 * "Leave the dungeon?" after a finished request (owner, Discord 2026-12-09
 * and 2026-12-10). The scene's half: a completion queues the question, the
 * question opens once the player is free, Leave is a live exit for this
 * player only, and Stay changes nothing. The queue's own rules are
 * `request-leave-offer.spec.ts`; the host's half of a party Leave is
 * `floor-sync.service.spec.ts`; the results heading is `loot-return.spec.ts`.
 */

const mission: Mission = {
    id: 'daily-delivery', kind: 'daily', type: 'deliver-item',
    dungeonId: 'tiny-woods', targetFloor: 1, client: 'Caterpie',
    target: 'oran-berry', difficulty: 1, reward: { money: 100, rp: 10 },
};

function call(scene: DungeonScene, method: string, ...args: unknown[]) {
    return (DungeonScene.prototype as unknown as Record<string, (...args: unknown[]) => unknown>)[method]
        .apply(scene, args);
}

describe('leave the dungeon after a finished request', () => {
    beforeEach(() => TestBed.configureTestingModule({}));

    function setup(opts: {
        party?: boolean;
        captured?: boolean;
        teammateStanding?: boolean;
        /** The run's jobs, as `loadActiveMissions` pairs them (default: the one delivery, ours). */
        missions?: { mission: Mission; doc: { id: string; status: string; progress?: Record<string, unknown> } | null; ownerPeerIds?: string[] }[];
        /** Anything else the path under test reads off the scene. */
        extra?: Record<string, unknown>;
    } = {}) {
        const store = TestBed.inject(DungeonTurnStore);
        store.startDungeon();
        let answer!: (leave: boolean) => void;
        const close = vi.fn((value?: boolean) => answer(value === true));
        const ask = vi.fn((_data: ConfirmData) => ({
            ref: { close },
            answer: new Promise<boolean>(done => { answer = done; }),
        }));
        const stop = vi.fn();
        const reportLeftRun = vi.fn();
        const carryFallenOut = vi.fn();
        const captured = { value: opts.captured ?? false };
        const scene = Object.assign(Object.create(DungeonScene.prototype), {
            trans: { instant: (key: string) => key },
            activeMissions: opts.missions ?? [{ mission, doc: { id: mission.id, status: 'accepted' } }],
            sharedMissionsDone: new Set<string>(),
            missionClientTiles: new Map([[mission.id, { x: 4, y: 7 }]]),
            missionClientSprites: new Map(),
            dungeonState: { clearMissionClient: vi.fn() },
            dungeonTurnStore: store,
            saveService: {
                completeMission: vi.fn().mockResolvedValue(true),
                updateMissionProgress: vi.fn().mockResolvedValue(true),
            },
            run: { isActive: () => true, runInstanceId: () => 'run-1', sparring: () => false },
            session: {
                isActive: () => opts.party === true,
                peers: () => opts.party
                    ? [{ peerId: 'peer-b', hp: opts.teammateStanding === false ? 0 : 20, location: 'dungeon' }]
                    : [],
            },
            floorSync: {
                reportLeftRun,
                reportMissionCompleted: vi.fn(),
                claimItem: vi.fn(),
                adoptMissionItem: vi.fn(),
                isDownedShared: () => opts.teammateStanding === false,
            },
            dialogService: { ask },
            turnEngine: { stop },
            crashReports: { reportRejection: () => (error: unknown) => { throw error; } },
            isDungeonInputCaptured: () => captured.value,
            isCoopDowned: () => false,
            carryFallenOut,
            ...opts.extra,
        }) as DungeonScene;
        return {
            scene, store, ask, close, stop, reportLeftRun, carryFallenOut, captured,
            answer: async (leave: boolean) => {
                answer(leave);
                await Promise.resolve();
                await Promise.resolve();
            },
        };
    }

    it('asks once the player is free, and Leave ends the run as a live exit', async () => {
        const h = setup({ captured: true });
        call(h.scene, 'settleMissionCompletion', mission.id);
        // A dialog, menu or card holds input: the question waits for it.
        call(h.scene, 'pollRequestLeaveOffer');
        expect(h.ask).not.toHaveBeenCalled();
        h.captured.value = false;
        call(h.scene, 'pollRequestLeaveOffer');
        call(h.scene, 'pollRequestLeaveOffer');
        expect(h.ask).toHaveBeenCalledOnce();
        const data = h.ask.mock.calls[0][0];
        expect(data).toMatchObject({
            title: 'story.dungeon.request-leave.title',
            body: 'story.dungeon.request-leave.body-done',
            confirmLabel: 'story.dungeon.request-leave.leave',
            cancelLabel: 'story.dungeon.request-leave.stay',
            defaultTo: 'cancel',
        });
        // Solo: no word about teammates.
        expect(data.note).toBeUndefined();

        await h.answer(true);
        expect(h.store.endReason()).toBe('escape');
        expect(h.stop).toHaveBeenCalledOnce();
        expect((h.scene as unknown as { leftAfterRequest: boolean }).leftAfterRequest).toBe(true);
        expect(h.reportLeftRun).not.toHaveBeenCalled();
    });

    it('keeps playing on Stay, and asks again when another request finishes', async () => {
        const h = setup();
        call(h.scene, 'settleMissionCompletion', mission.id);
        call(h.scene, 'pollRequestLeaveOffer');
        await h.answer(false);
        expect(h.store.endReason()).toBeNull();
        expect(h.stop).not.toHaveBeenCalled();
        call(h.scene, 'pollRequestLeaveOffer');
        expect(h.ask).toHaveBeenCalledOnce();

        call(h.scene, 'settleEscortCompletion', 'not-an-escort');
        call(h.scene, 'pollRequestLeaveOffer');
        expect(h.ask).toHaveBeenCalledOnce();
        Object.assign(h.scene, {
            activeMissions: [{
                mission: { ...mission, id: 'escort-job', type: 'escort' },
                doc: { id: 'escort-job', status: 'accepted' },
            }],
        });
        call(h.scene, 'settleEscortCompletion', 'escort-job');
        call(h.scene, 'pollRequestLeaveOffer');
        expect(h.ask).toHaveBeenCalledTimes(2);
    });

    it('asks nothing for a completion only caught up on from an adopted floor', () => {
        const h = setup();
        call(h.scene, 'settleMissionCompletion', mission.id, false);
        call(h.scene, 'pollRequestLeaveOffer');
        expect(h.ask).not.toHaveBeenCalled();
    });

    it('takes the question away when the run ends under it', () => {
        const h = setup();
        call(h.scene, 'settleMissionCompletion', mission.id);
        call(h.scene, 'pollRequestLeaveOffer');
        expect(h.ask).toHaveBeenCalledOnce();
        h.store.setEndReason('defeat');
        call(h.scene, 'pollRequestLeaveOffer');
        expect(h.close).toHaveBeenCalledWith(false);
    });

    it('in a party, says each member chooses alone and tells the host this one left', async () => {
        const h = setup({ party: true });
        call(h.scene, 'settleMissionCompletion', mission.id);
        call(h.scene, 'pollRequestLeaveOffer');
        expect(h.ask.mock.calls[0][0].note).toBe('story.dungeon.request-leave.party-note');
        await h.answer(true);
        expect(h.reportLeftRun).toHaveBeenCalledOnce();
        // A teammate still stands to revive anyone down: nobody is carried.
        expect(h.carryFallenOut).not.toHaveBeenCalled();
        expect(h.store.endReason()).toBe('escape');
    });

    it('carries the fallen out when the leaver was the last one standing', async () => {
        const h = setup({ party: true, teammateStanding: false });
        call(h.scene, 'settleMissionCompletion', mission.id);
        call(h.scene, 'pollRequestLeaveOffer');
        await h.answer(true);
        expect(h.carryFallenOut).toHaveBeenCalledOnce();
    });

    describe("a rescue whose reward another rescuer took (#6019, found at a stairs)", () => {
        const rescueId = 'player-rescue-42';
        const queueRewardGone = (scene: DungeonScene) =>
            (scene as unknown as { requestLeave: { queue(kind: 'reward-gone', id: string): void } })
                .requestLeave.queue('reward-gone', rescueId);
        const logKeys = (store: InstanceType<typeof DungeonTurnStore>) => store.messages().map(m => m.key);

        it('Leave is a live escape exit under its own words, not the request-done ones', async () => {
            const h = setup();
            queueRewardGone(h.scene);
            call(h.scene, 'pollRequestLeaveOffer');
            expect(h.ask.mock.calls[0][0]).toMatchObject({
                title: 'story.dungeon.rescue-reward-gone.title',
                body: 'story.dungeon.rescue-reward-gone.body',
            });
            await h.answer(true);
            expect(h.store.endReason()).toBe('escape');
            expect(h.stop).toHaveBeenCalledOnce();
            // The results keep the plain escape heading (`loot-return.spec.ts`).
            expect((h.scene as unknown as { leftAfterRequest: boolean }).leftAfterRequest).toBe(false);
            expect(logKeys(h.store)).toContain('dungeon.log.rescue.reward-gone-leaving');
            expect(logKeys(h.store)).not.toContain('dungeon.log.mission.leaving');
        });

        it('Continue changes nothing', async () => {
            const h = setup();
            queueRewardGone(h.scene);
            call(h.scene, 'pollRequestLeaveOffer');
            await h.answer(false);
            expect(h.store.endReason()).toBeNull();
            expect(h.stop).not.toHaveBeenCalled();
            call(h.scene, 'pollRequestLeaveOffer');
            expect(h.ask).toHaveBeenCalledOnce();
        });

        it('in a party, Leave is the same per-member exit', async () => {
            const h = setup({ party: true });
            queueRewardGone(h.scene);
            call(h.scene, 'pollRequestLeaveOffer');
            expect(h.ask.mock.calls[0][0].note).toBe('story.dungeon.request-leave.party-note');
            await h.answer(true);
            expect(h.reportLeftRun).toHaveBeenCalledOnce();
            expect(h.store.endReason()).toBe('escape');
        });
    });

    /**
     * Every way a request finishes on the floor, each asking (owner, Discord
     * 2026-12-19: "not fixed"). A solo find-item job never asked: its item is
     * staged untagged, and that pickup wrote the evidence by hand.
     */
    describe('every kind of finished request asks', () => {
        const job = (over: Partial<Mission>): Mission => ({ ...mission, ...over });
        const ours = (m: Mission) => ({ mission: m, doc: { id: m.id, status: 'accepted', progress: {} } });
        const asked = (h: ReturnType<typeof setup>) => {
            call(h.scene, 'pollRequestLeaveOffer');
            return h.ask.mock.calls.map(([data]) => data.body);
        };

        it('a solo find-item job: picking its (untagged) item up asks, saying it has to get out', () => {
            const find = job({ id: 'daily-find', type: 'find-item', target: 'oran-berry' });
            const h = setup({ missions: [ours(find)] });
            call(h.scene, 'onItemPickedUp', { x: 3, y: 3, itemKey: 'oran-berry', count: 1 });
            expect(asked(h)).toEqual(['story.dungeon.request-leave.body-found']);
            expect(h.store.messages().map(m => m.key)).toContain('dungeon.log.mission.item-found');
            expect(h.scene['saveService'].updateMissionProgress).toHaveBeenCalledWith('daily-find', { found: true });
            // Another copy of the same item finds nothing more, and asks nothing more.
            call(h.scene, 'onItemPickedUp', { x: 4, y: 3, itemKey: 'oran-berry', count: 1 });
            expect(asked(h)).toHaveLength(1);
        });

        it('a pickup that is no job’s item asks nothing', () => {
            const find = job({ id: 'daily-find', type: 'find-item', target: 'oran-berry' });
            const h = setup({ missions: [ours(find)] });
            call(h.scene, 'onItemPickedUp', { x: 3, y: 3, itemKey: 'apple', count: 1 });
            expect(asked(h)).toEqual([]);
        });

        it('a solo outlaw: its defeat asks', () => {
            const outlaw = job({ id: 'daily-outlaw', type: 'defeat-outlaw', target: 'Ekans' });
            const h = setup({ missions: [ours(outlaw)] });
            call(h.scene, 'settleOutlawDefeat', 'daily-outlaw');
            expect(asked(h)).toEqual(['story.dungeon.request-leave.body-done']);
            expect(h.scene['saveService'].completeMission).toHaveBeenCalledWith('daily-outlaw', { defeated: true });
        });

        it('a party outlaw: the defeat goes to the host, and its ordered completion asks', () => {
            const outlaw = job({ id: 'daily-outlaw', type: 'defeat-outlaw', target: 'Ekans' });
            const h = setup({ party: true, missions: [ours(outlaw)] });
            call(h.scene, 'settleOutlawDefeat', 'daily-outlaw');
            expect(h.scene['floorSync'].reportMissionCompleted).toHaveBeenCalledWith('daily-outlaw');
            expect(asked(h)).toEqual([]);
            call(h.scene, 'settleMissionCompletion', 'daily-outlaw');
            expect(asked(h)).toEqual(['story.dungeon.request-leave.body-done']);
        });

        it('a solo rescue: reaching the client asks', () => {
            const rescue = job({ id: 'daily-rescue', type: 'rescue', target: 'Pidgey' });
            const h = setup({ missions: [ours(rescue)] });
            call(h.scene, 'settleMissionCompletion', 'daily-rescue');
            expect(asked(h)).toEqual(['story.dungeon.request-leave.body-done']);
        });

        it("a player's rescue job asks once the board has the rescue", async () => {
            const id = 'player-rescue-42';
            const rescue = job({ id, kind: 'player-rescue', type: 'rescue', target: 'Pidgey' });
            const h = setup({
                missions: [ours(rescue)],
                extra: {
                    rescueVisit: {},
                    rescueConfirm: { confirm: vi.fn().mockResolvedValue({ kind: 'confirmed' }) },
                },
            });
            const run = h.scene['run'] as unknown as Record<string, unknown>;
            run['runSeed'] = () => 7;
            call(h.scene, 'settleMissionCompletion', id);
            expect(asked(h)).toEqual([]);
            const pending = h.scene['pendingRescueCompletions'] as Map<string, Promise<void>>;
            await Promise.all(pending.values());
            expect(asked(h)).toEqual(['story.dungeon.request-leave.body-done']);
        });

        it('an SOS rescue (a code another player posted) asks', () => {
            const id = 'player-rescue-code-ABCD';
            const rescue = job({ id, kind: 'player-rescue', type: 'rescue', target: 'Pidgey' });
            const h = setup({
                missions: [ours(rescue)],
                extra: { rescueCodes: { read: () => ({ ok: false }) } },
            });
            call(h.scene, 'settleMissionCompletion', id);
            expect(asked(h)).toEqual(['story.dungeon.request-leave.body-done']);
        });

        it('a solo escort: reaching its floor alive asks', async () => {
            const escort = job({ id: 'daily-escort', type: 'escort', targetFloor: 2 });
            const h = setup({
                missions: [ours(escort)],
                extra: {
                    entityGrid: {},
                    playerAdapter: {},
                    allyCarry: new Map([['escort-daily-escort', { hp: 10 }]]),
                },
            });
            await call(h.scene, 'spawnEscortClients', 2);
            expect(h.store.messages().map(m => m.key)).toContain('dungeon.log.mission.escort-complete');
            expect(asked(h)).toEqual(['story.dungeon.request-leave.body-done']);
        });

        it("in a party, a teammate's job finished asks us too (we own none of it)", () => {
            const rescue = job({ id: 'their-rescue', type: 'rescue', target: 'Pidgey' });
            const h = setup({ party: true, missions: [{ mission: rescue, doc: null }] });
            call(h.scene, 'settleMissionCompletion', 'their-rescue');
            expect(asked(h)).toEqual(['story.dungeon.request-leave.body-done']);
            expect(h.ask.mock.calls[0][0].note).toBe('story.dungeon.request-leave.party-note');
            expect(h.scene['saveService'].completeMission).not.toHaveBeenCalled();
        });

        it("in a party, a find-item job's item settling asks the owner and the helper alike", () => {
            const find = job({ id: 'plan-find', type: 'find-item', target: 'oran-berry' });
            for (const self of ['owner', 'helper']) {
                const h = setup({
                    party: true,
                    missions: [{
                        ...(self === 'owner' ? ours(find) : { mission: find, doc: null }),
                        ownerPeerIds: ['owner'],
                    }],
                });
                Object.assign(h.scene['session'], { selfId: self });
                call(h.scene, 'settleMissionItemClaim', 'plan-find', 'helper', 'owner', 'oran-berry', 1);
                expect(asked(h)).toEqual(['story.dungeon.request-leave.body-found']);
            }
        });
    });
});
