import { TestBed } from '@angular/core/testing';
import { PmdAuthService } from '../../../core/services/auth/pmd-auth.service';
import { BALANCE } from '../../../shared/config/balance.config';
import { RescueConfirmService, rescueConfirmBackoffMs } from './rescue-confirm.service';
import { RescueService } from './rescue.service';
import type { RescueCompletionResult, RescueJob } from './rescue.service';

const job: RescueJob = {
    id: 42, dungeonId: 'tiny-woods', dungeonIndex: 1, floor: 2, seed: '123',
    teamName: 'Fallen', leaderSpecies: 'Pikachu', status: 'rescued', createdAt: '2026-12-06',
};
const tooSoon: RescueCompletionResult = { kind: 'refused', code: 'rescue-too-soon' };
const success: RescueCompletionResult = { kind: 'success', job, reward: 'full' };

/**
 * The marker's completion and every turn-in ask api-time through here, and a
 * `rescue-too-soon` is asked again in the background (owner 2026-12-06), so
 * the rescued team is home about a minute after the claim, whatever the
 * rescuer does next.
 */
describe('RescueConfirmService', () => {
    const auth = { accountVersion: 1 };
    let complete: ReturnType<typeof vi.fn<RescueService['complete']>>;

    function setup(): RescueConfirmService {
        auth.accountVersion = 1;
        complete = vi.fn<RescueService['complete']>();
        TestBed.configureTestingModule({
            providers: [
                { provide: RescueService, useValue: { complete } },
                { provide: PmdAuthService, useValue: auth },
            ],
        });
        return TestBed.inject(RescueConfirmService);
    }

    beforeEach(() => vi.useFakeTimers());
    afterEach(() => {
        TestBed.resetTestingModule();
        vi.useRealTimers();
    });

    it('answers a confirmed rescue from its first answer, without asking again', async () => {
        const confirmer = setup();
        complete.mockResolvedValue(success);
        expect(await confirmer.confirm(42)).toEqual(success);
        expect(await confirmer.confirm(42)).toEqual(success);
        expect(complete).toHaveBeenCalledTimes(1);
    });

    it('keeps a points-only answer points-only when it answers again from the cache', async () => {
        const confirmer = setup();
        const lost = { ...job, rewardWon: false, rewardClaimed: true, rewardItemId: null };
        complete.mockResolvedValue({ kind: 'success', job: lost, reward: 'points-only' });
        expect(await confirmer.confirm(42)).toEqual({ kind: 'success', job: lost, reward: 'points-only' });
        expect(await confirmer.confirm(42)).toEqual({ kind: 'success', job: lost, reward: 'points-only' });
        expect(complete).toHaveBeenCalledTimes(1);
    });

    it('shares one request between callers that ask at once', async () => {
        const confirmer = setup();
        complete.mockResolvedValue(success);
        const [a, b] = await Promise.all([confirmer.confirm(42), confirmer.confirm(42)]);
        expect(a).toEqual(success);
        expect(b).toEqual(success);
        expect(complete).toHaveBeenCalledTimes(1);
    });

    it('keeps asking after a too-soon, in the background, until the server confirms it', async () => {
        const confirmer = setup();
        const heard: number[] = [];
        confirmer.confirmed$.subscribe(id => heard.push(id));
        complete.mockResolvedValueOnce(tooSoon).mockResolvedValueOnce(tooSoon).mockResolvedValue(success);

        expect(await confirmer.confirm(42)).toEqual(tooSoon);
        expect(confirmer.retrying(42)).toBe(true);
        await vi.advanceTimersByTimeAsync(BALANCE.rescueConfirm.retryMs);
        expect(complete).toHaveBeenCalledTimes(2);
        expect(heard).toEqual([]);
        await vi.advanceTimersByTimeAsync(BALANCE.rescueConfirm.retryMs);
        expect(complete).toHaveBeenCalledTimes(3);
        expect(heard).toEqual([42]);
        expect(confirmer.retrying(42)).toBe(false);

        // …and a turn-in afterwards reads that answer rather than asking again.
        expect(await confirmer.confirm(42)).toEqual(success);
        expect(complete).toHaveBeenCalledTimes(3);
    });

    it('rides out a dropped request during the background retry', async () => {
        const confirmer = setup();
        complete.mockResolvedValueOnce(tooSoon).mockResolvedValueOnce({ kind: 'unavailable' }).mockResolvedValue(success);
        await confirmer.confirm(42);
        await vi.advanceTimersByTimeAsync(BALANCE.rescueConfirm.retryMs);
        expect(complete).toHaveBeenCalledTimes(2);
        // No answer is asked again further apart than a too-soon is.
        await vi.advanceTimersByTimeAsync(rescueConfirmBackoffMs(2) - 1);
        expect(complete).toHaveBeenCalledTimes(2);
        await vi.advanceTimersByTimeAsync(1);
        expect(complete).toHaveBeenCalledTimes(3);
        expect(await confirmer.confirm(42)).toEqual(success);
    });

    it('stops at a final refusal, which is the turn-in\'s to word', async () => {
        const confirmer = setup();
        complete.mockResolvedValueOnce(tooSoon).mockResolvedValue({ kind: 'refused', code: 'rescue-withdrawn' });
        await confirmer.confirm(42);
        await vi.advanceTimersByTimeAsync(BALANCE.rescueConfirm.retryMs * 5);
        expect(complete).toHaveBeenCalledTimes(2);
        expect(confirmer.retrying(42)).toBe(false);
    });

    // The marker records a rescue it could not confirm (Discord 2026-12-10,
    // "The rescue could not be confirmed"), and this retry is what confirms
    // it and tells the square to turn it in.
    it('retries a first answer of unavailable in the background and says when it is confirmed', async () => {
        const confirmer = setup();
        const heard: number[] = [];
        confirmer.confirmed$.subscribe(id => heard.push(id));
        complete.mockResolvedValueOnce({ kind: 'unavailable' }).mockResolvedValueOnce({ kind: 'unavailable' }).mockResolvedValue(success);
        expect(await confirmer.confirm(42)).toEqual({ kind: 'unavailable' });
        expect(confirmer.retrying(42)).toBe(true);
        await vi.advanceTimersByTimeAsync(rescueConfirmBackoffMs(1));
        expect(complete).toHaveBeenCalledTimes(2);
        await vi.advanceTimersByTimeAsync(rescueConfirmBackoffMs(2));
        expect(complete).toHaveBeenCalledTimes(3);
        expect(heard).toEqual([42]);
        expect(confirmer.retrying(42)).toBe(false);
    });

    // A night of rescues (Discord 2026-12-10, nine pages of SOS on the
    // board) can put a rescuer over api-time's rescue-write throttle, 30
    // writes an hour, and every try is a 429 until the hour is up. Twelve
    // tries twenty seconds apart spent twelve more writes in four minutes and
    // gave up; spread out, the retries reach past the hour.
    it('spreads its unanswered retries past the rescue-write throttle\'s hour, never further apart than its cap', async () => {
        const { retryMs, maxRetryMs, attempts } = BALANCE.rescueConfirm;
        expect(rescueConfirmBackoffMs(1)).toBe(retryMs);
        expect(rescueConfirmBackoffMs(2)).toBe(retryMs * 2);
        expect(rescueConfirmBackoffMs(attempts)).toBe(maxRetryMs);
        let total = 0;
        for (let tries = 1; tries <= attempts; tries++) total += rescueConfirmBackoffMs(tries);
        expect(total).toBeGreaterThan(60 * 60 * 1000);

        const confirmer = setup();
        complete.mockResolvedValue({ kind: 'unavailable' });
        await confirmer.confirm(42);
        await vi.advanceTimersByTimeAsync(total + maxRetryMs);
        expect(complete).toHaveBeenCalledTimes(attempts + 1);
        expect(confirmer.retrying(42)).toBe(false);
    });

    it('keeps asking after a 429, spaced as an unanswered request is, until the guild confirms it', async () => {
        const confirmer = setup();
        const heard: number[] = [];
        confirmer.confirmed$.subscribe(id => heard.push(id));
        complete.mockResolvedValueOnce({ kind: 'throttled' }).mockResolvedValueOnce({ kind: 'throttled' }).mockResolvedValue(success);
        expect(await confirmer.confirm(42)).toEqual({ kind: 'throttled' });
        expect(confirmer.retrying(42)).toBe(true);
        await vi.advanceTimersByTimeAsync(rescueConfirmBackoffMs(1));
        expect(complete).toHaveBeenCalledTimes(2);
        await vi.advanceTimersByTimeAsync(rescueConfirmBackoffMs(2) - 1);
        expect(complete).toHaveBeenCalledTimes(2);
        await vi.advanceTimersByTimeAsync(1);
        expect(complete).toHaveBeenCalledTimes(3);
        expect(heard).toEqual([42]);
    });

    it('gives up after its bounded number of tries', async () => {
        const confirmer = setup();
        complete.mockResolvedValue(tooSoon);
        await confirmer.confirm(42);
        await vi.advanceTimersByTimeAsync(BALANCE.rescueConfirm.retryMs * (BALANCE.rescueConfirm.attempts + 5));
        expect(complete).toHaveBeenCalledTimes(BALANCE.rescueConfirm.attempts + 1);
        expect(confirmer.retrying(42)).toBe(false);
    });

    it('drops every answer and retry when another account signs in', async () => {
        const confirmer = setup();
        complete.mockResolvedValueOnce(success).mockResolvedValueOnce(tooSoon);
        await confirmer.confirm(42);
        await confirmer.confirm(7);
        expect(confirmer.retrying(7)).toBe(true);
        auth.accountVersion = 2;
        expect(confirmer.retrying(7)).toBe(false);
        complete.mockResolvedValue(tooSoon);
        // The new account's own answer, not the old account's cached success
        expect(await confirmer.confirm(42)).toEqual(tooSoon);
        await vi.advanceTimersByTimeAsync(0);
        expect(complete).toHaveBeenCalledTimes(3);
    });
});
