import { offerRescueReclaim, reclaimPrompt } from './rescue-reclaim';
import type { LapsedClaimState, RescueClaimResult, RescueJob } from './rescue.service';

const claimedJob: RescueJob = {
    id: 42, dungeonId: 'tiny-woods', dungeonIndex: 1, floor: 2, seed: '123',
    teamName: 'Team Fallen', leaderSpecies: 'Pikachu', status: 'claimed', createdAt: '2026-11-10T00:00:00Z',
};
const t = (key: string, params?: Record<string, unknown>) => `${key}${params?.['team'] ? `(${String(params['team'])})` : ''}`;

function harness(state: LapsedClaimState, claim: RescueClaimResult = { kind: 'claimed', job: claimedJob }, answer = true) {
    const lapsedClaimState = vi.fn(async () => state);
    const claimOutcome = vi.fn(async () => claim);
    const confirm = vi.fn(async () => answer);
    let alive = true;
    const run = () => offerRescueReclaim({
        rescue: { lapsedClaimState, claimOutcome }, dialogs: { confirm }, jobId: 42, teamName: 'Team Fallen', t,
        alive: () => alive,
    });
    return { lapsedClaimState, claimOutcome, confirm, run, kill: () => { alive = false; } };
}

describe('offering a lapsed rescue claim again (api-time #552)', () => {
    it('names the team and the action, and opens on claiming again', () => {
        const prompt = reclaimPrompt('Team Fallen', t);
        expect(prompt).toEqual({
            title: 'story.rescue.reclaim-title(Team Fallen)',
            body: 'story.rescue.reclaim-body(Team Fallen)',
            confirmLabel: 'story.rescue.reclaim-confirm(Team Fallen)',
            cancelLabel: 'story.rescue.reclaim-decline(Team Fallen)',
        });
        expect(prompt.defaultTo).toBeUndefined();
    });

    it('asks only when the board still has the job open, then claims it', async () => {
        const h = harness('claimable');
        expect(await h.run()).toBe('reclaimed');
        expect(h.confirm).toHaveBeenCalledOnce();
        expect(h.claimOutcome).toHaveBeenCalledExactlyOnceWith(42);
    });

    it.each([['gone', 'gone'], ['unreachable', 'unavailable']] as const)(
        'never asks when the board says %s', async (state, outcome) => {
            const h = harness(state);
            expect(await h.run()).toBe(outcome);
            expect(h.confirm).not.toHaveBeenCalled();
            expect(h.claimOutcome).not.toHaveBeenCalled();
        });

    it('lets the rescuer decline without claiming', async () => {
        const h = harness('claimable', undefined, false);
        expect(await h.run()).toBe('declined');
        expect(h.claimOutcome).not.toHaveBeenCalled();
    });

    it.each(['gone', 'unavailable'] as const)('passes a %s claim through', async kind => {
        const h = harness('claimable', { kind });
        expect(await h.run()).toBe(kind);
    });

    it('opens no prompt and claims nothing for a visit that ended while the board was read', async () => {
        const h = harness('claimable');
        h.lapsedClaimState.mockImplementation(async () => { h.kill(); return 'claimable'; });
        expect(await h.run()).toBe('stale');
        expect(h.confirm).not.toHaveBeenCalled();
        expect(h.claimOutcome).not.toHaveBeenCalled();
    });
});
