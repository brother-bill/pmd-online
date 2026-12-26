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

    it('claims nothing when the board cannot be read', async () => {
        const h = harness('unreachable');
        expect(await h.run()).toBe('unavailable');
        expect(h.confirm).not.toHaveBeenCalled();
        expect(h.claimOutcome).not.toHaveBeenCalled();
    });

    // api-time's board leaves out SOSes that can still be claimed: all but
    // one of a poster's rescued ones, and every one of a partner past the
    // pair caps. Reading that as "no longer open" threw a finished rescue away.
    it.each([
        ['claimed', { kind: 'claimed', job: claimedJob }, 'reclaimed'],
        ['refused', { kind: 'gone' }, 'gone'],
        ['unanswered', { kind: 'unavailable' }, 'unavailable'],
    ] as const)('asks the server itself about a job the board does not list: %s', async (_case, claim, outcome) => {
        const h = harness('gone', claim);
        expect(await h.run()).toBe(outcome);
        expect(h.confirm).not.toHaveBeenCalled();
        expect(h.claimOutcome).toHaveBeenCalledExactlyOnceWith(42);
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

    it('tells a visit that ended during the claim that the job is held again, and nothing else', async () => {
        const held = harness('claimable');
        held.claimOutcome.mockImplementation(async () => { held.kill(); return { kind: 'claimed', job: claimedJob }; });
        expect(await held.run()).toBe('reclaimed');
        const lost = harness('claimable');
        lost.claimOutcome.mockImplementation(async () => { lost.kill(); return { kind: 'gone' }; });
        expect(await lost.run()).toBe('stale');
    });

    it('opens no prompt and claims nothing for a visit that ended while the board was read', async () => {
        const h = harness('claimable');
        h.lapsedClaimState.mockImplementation(async () => { h.kill(); return 'claimable'; });
        expect(await h.run()).toBe('stale');
        expect(h.confirm).not.toHaveBeenCalled();
        expect(h.claimOutcome).not.toHaveBeenCalled();
    });
});
