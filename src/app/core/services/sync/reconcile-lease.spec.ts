import {
    LEASE_MAX_WAIT_MS,
    LEASE_TTL_MS,
    RECONCILE_LEASE_KEY,
    ReconcileLease,
} from './reconcile-lease';

/**
 * Two tabs of the game are two clients of one save. These tests stand in for
 * them with two `ReconcileLease` instances over the one jsdom localStorage —
 * which is exactly what two tabs share.
 */
describe('reconcile lease (one reconciler per device)', () => {
    afterEach(() => {
        vi.useRealTimers();
    });

    it('lets the first tab in and keeps the second out', () => {
        const first = new ReconcileLease('tab-a');
        const second = new ReconcileLease('tab-b');

        expect(first.acquire()).toBe(true);
        expect(second.acquire()).toBe(false);
        expect(first.held).toBe(true);

        first.release();
        expect(second.acquire()).toBe(true);
    });

    it('is re-entrant for its own holder', () => {
        const lease = new ReconcileLease('tab-a');
        expect(lease.acquire()).toBe(true);
        expect(lease.acquire()).toBe(true);
        lease.release();
    });

    it('releases nothing when it is not the holder', () => {
        const first = new ReconcileLease('tab-a');
        first.acquire();
        new ReconcileLease('tab-b').release();
        expect(first.held).toBe(true);
        first.release();
    });

    it('expires a lease whose tab was closed mid-prompt', () => {
        vi.useFakeTimers();
        // No release and no renewal — the tab is gone, and the question it
        // was asking has to become somebody else's.
        localStorage.setItem(
            RECONCILE_LEASE_KEY,
            JSON.stringify({ owner: 'closed-tab', expiresAt: Date.now() + LEASE_TTL_MS }),
        );
        const survivor = new ReconcileLease('tab-b');
        expect(survivor.acquire()).toBe(false);

        vi.advanceTimersByTime(LEASE_TTL_MS + 1);
        expect(survivor.acquire()).toBe(true);
        survivor.release();
    });

    it('renews itself while a prompt sits unanswered', () => {
        vi.useFakeTimers();
        const holder = new ReconcileLease('tab-a');
        holder.acquire();

        // Well past the TTL: an open prompt is the case the lease exists for,
        // so the holder must not quietly lose it to its own patience.
        vi.advanceTimersByTime(LEASE_TTL_MS * 3);
        expect(new ReconcileLease('tab-b').acquire()).toBe(false);
        holder.release();
    });

    it('wakes a waiting tab when the holder answers', async () => {
        vi.useFakeTimers();
        const holder = new ReconcileLease('tab-a');
        const waiter = new ReconcileLease('tab-b');
        holder.acquire();

        let woke = false;
        const wait = waiter.waitForRelease().then(() => (woke = true));
        // Past the TTL, so it is the holder's renewal that keeps the waiter
        // out, not a lease that simply has not expired yet.
        await vi.advanceTimersByTimeAsync(LEASE_TTL_MS * 2);
        expect(woke).toBe(false);

        holder.release();
        // Its next poll (a quarter-second one) finds the lease free.
        await vi.advanceTimersByTimeAsync(1_000);
        await wait;
        expect(woke).toBe(true);
    });

    it('does not wait at all when nobody holds it', async () => {
        await new ReconcileLease('tab-a').waitForRelease(0);
        expect(true).toBe(true);
    });

    it('goes ahead rather than waiting forever on a holder that never answers', async () => {
        vi.useFakeTimers();
        const holder = new ReconcileLease('tab-a');
        holder.acquire();
        // Degrading to "both tabs ask" beats a tab that never syncs again.
        let gaveUp = false;
        void new ReconcileLease('tab-b').waitForRelease().then(() => (gaveUp = true));
        await vi.advanceTimersByTimeAsync(LEASE_MAX_WAIT_MS - LEASE_TTL_MS);
        expect(gaveUp).toBe(false);
        // One more TTL reaches the bound, with the holder renewing throughout.
        await vi.advanceTimersByTimeAsync(LEASE_TTL_MS);
        expect(gaveUp).toBe(true);
        expect(holder.held).toBe(true);
        holder.release();
    });
});
