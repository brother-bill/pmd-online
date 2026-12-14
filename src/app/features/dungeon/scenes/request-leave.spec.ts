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

    function setup(opts: { party?: boolean; captured?: boolean; teammateStanding?: boolean } = {}) {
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
            activeMissions: [{ mission, doc: { id: mission.id, status: 'accepted' } }],
            sharedMissionsDone: new Set<string>(),
            missionClientTiles: new Map([[mission.id, { x: 4, y: 7 }]]),
            missionClientSprites: new Map(),
            dungeonState: { clearMissionClient: vi.fn() },
            dungeonTurnStore: store,
            saveService: { completeMission: vi.fn().mockResolvedValue(true) },
            run: { isActive: () => true, runInstanceId: () => 'run-1', sparring: () => false },
            session: {
                isActive: () => opts.party === true,
                peers: () => opts.party
                    ? [{ peerId: 'peer-b', hp: opts.teammateStanding === false ? 0 : 20, location: 'dungeon' }]
                    : [],
            },
            floorSync: {
                reportLeftRun,
                isDownedShared: () => opts.teammateStanding === false,
            },
            dialogService: { ask },
            turnEngine: { stop },
            crashReports: { reportRejection: () => (error: unknown) => { throw error; } },
            isDungeonInputCaptured: () => captured.value,
            isCoopDowned: () => false,
            carryFallenOut,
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
});
