import { TestBed } from '@angular/core/testing';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ConfirmData } from '../../../shared/components/dialog/confirm-dialog/confirm-dialog.component';
import { DungeonScene } from './dungeon.scene';
import { DungeonTurnStore } from '../lib/turn-system/dungeon-turn.store';
import { rescueJobToMission, type RescueJob } from '../services/rescue.service';

/**
 * At each stairs the run re-reads its claimed rescue (#6019 follow-up, after
 * #6297's entrance check) and says ONCE when another rescuer already took
 * the reward item. The rule itself is `rescue-reward-gone.spec.ts`, the
 * queue's order `request-leave-offer.spec.ts`, and Leave's exit
 * `request-leave.spec.ts`; this is the scene's read and rewrite.
 */

const job = (extra: Partial<RescueJob> = {}): RescueJob => ({
    id: 42, dungeonId: 'tiny-woods', dungeonIndex: 1, floor: 3, seed: '987654',
    teamName: 'Team Fallen', leaderSpecies: 'Pikachu', status: 'claimed',
    createdAt: '2026-12-10T00:00:00Z', ...extra,
});

function call(scene: DungeonScene, method: string, ...args: unknown[]) {
    return (DungeonScene.prototype as unknown as Record<string, (...args: unknown[]) => unknown>)[method]
        .apply(scene, args);
}

describe('the claimed rescue re-read at each stairs', () => {
    beforeEach(() => TestBed.configureTestingModule({}));

    function setup(opts: { answer?: RescueJob[]; signedIn?: boolean } = {}) {
        const store = TestBed.inject(DungeonTurnStore);
        store.startDungeon();
        const mission = rescueJobToMission(job());
        const entry = { mission, doc: { id: mission.id, status: 'accepted', missionJson: mission } };
        const runId = { value: 'run-1' };
        let reply: (jobs: RescueJob[]) => void = () => undefined;
        const listMine = vi.fn(() => opts.answer
            ? Promise.resolve(opts.answer)
            : new Promise<RescueJob[]>(done => { reply = done; }));
        const refreshAcceptedMission = vi.fn().mockResolvedValue(true);
        const ask = vi.fn((_data: ConfirmData) => ({
            ref: { close: vi.fn() },
            answer: new Promise<boolean>(() => undefined),
        }));
        const scene = Object.assign(Object.create(DungeonScene.prototype), {
            trans: { instant: (key: string) => key },
            auth: { isSignedIn: () => opts.signedIn ?? true },
            rescue: { listMine },
            saveService: { refreshAcceptedMission },
            activeMissions: [entry],
            dungeonTurnStore: store,
            run: {
                isActive: () => true,
                runInstanceId: () => runId.value,
                dungeon: () => ({ id: 'tiny-woods' }),
                sparring: () => false,
            },
            session: { isActive: () => false, peers: () => [] },
            dialogService: { ask },
            crashReports: { reportRejection: () => (error: unknown) => { throw error; } },
            isDungeonInputCaptured: () => false,
            isCoopDowned: () => false,
        }) as DungeonScene;
        const stairs = () => call(scene, 'recheckRescueReward') as Promise<void>;
        return { scene, store, entry, runId, listMine, refreshAcceptedMission, ask, stairs, reply: (jobs: RescueJob[]) => reply(jobs) };
    }

    it('says it once over two stairs, and rewrites the mission to points only once', async () => {
        const h = setup({ answer: [job({ rewardClaimed: true })] });
        await h.stairs();
        call(h.scene, 'pollRequestLeaveOffer');
        await h.stairs();
        call(h.scene, 'pollRequestLeaveOffer');

        expect(h.ask).toHaveBeenCalledOnce();
        expect(h.ask.mock.calls[0][0]).toMatchObject({
            title: 'story.dungeon.rescue-reward-gone.title',
            body: 'story.dungeon.rescue-reward-gone.body',
            confirmLabel: 'story.dungeon.rescue-reward-gone.leave',
            cancelLabel: 'story.dungeon.rescue-reward-gone.continue',
            defaultTo: 'cancel',
        });
        expect(h.refreshAcceptedMission).toHaveBeenCalledOnce();
        const written = h.refreshAcceptedMission.mock.calls[0][0];
        expect(written.reward.item).toBeUndefined();
        // The floor's copy drops the item too, so the second stairs reads nothing.
        expect(h.entry.mission.reward.item).toBeUndefined();
        expect(h.entry.doc.missionJson).toBe(written);
        expect(h.listMine).toHaveBeenCalledOnce();
    });

    it('says nothing on an older server\'s answer (no rewardClaimed), and reads again at the next stairs', async () => {
        const h = setup({ answer: [job()] });
        await h.stairs();
        call(h.scene, 'pollRequestLeaveOffer');
        expect(h.ask).not.toHaveBeenCalled();
        expect(h.refreshAcceptedMission).not.toHaveBeenCalled();
        expect(h.entry.mission.reward.item).toBeTruthy();
        await h.stairs();
        expect(h.listMine).toHaveBeenCalledTimes(2);
    });

    it('says nothing when the read comes back empty (offline, or signed out on the server)', async () => {
        const h = setup({ answer: [] });
        await h.stairs();
        call(h.scene, 'pollRequestLeaveOffer');
        expect(h.ask).not.toHaveBeenCalled();
        expect(h.refreshAcceptedMission).not.toHaveBeenCalled();
    });

    it('reads nothing signed out', async () => {
        const h = setup({ answer: [job({ rewardClaimed: true })], signedIn: false });
        await h.stairs();
        expect(h.listMine).not.toHaveBeenCalled();
    });

    it('drops an answer that arrives after the run changed', async () => {
        const h = setup();
        const read = h.stairs();
        h.runId.value = 'run-2';
        h.reply([job({ rewardClaimed: true })]);
        await read;
        call(h.scene, 'pollRequestLeaveOffer');
        expect(h.ask).not.toHaveBeenCalled();
        expect(h.refreshAcceptedMission).not.toHaveBeenCalled();
        expect(h.entry.mission.reward.item).toBeTruthy();
    });

    it('drops an answer that arrives after the run ended', async () => {
        const h = setup();
        const read = h.stairs();
        h.store.setEndReason('defeat');
        h.reply([job({ rewardClaimed: true })]);
        await read;
        call(h.scene, 'pollRequestLeaveOffer');
        expect(h.ask).not.toHaveBeenCalled();
        expect(h.refreshAcceptedMission).not.toHaveBeenCalled();
    });
});
