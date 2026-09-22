/**
 * One save reconciliation per DEVICE, not per tab.
 *
 * RxDB runs `multiInstance` by default and the session lives in localStorage,
 * so two tabs of the game are two fully-equipped clients of the same save:
 * both construct `SyncService`, both pull, both reach the same verdict and
 * both put the restore/keep question on screen. The player answers one of
 * them and the other is still asking — about a decision that has already been
 * made, with a cloud save that may no longer be the one it pulled.
 *
 * This is a mutual-exclusion lease over localStorage: one tab reconciles, the
 * others wait for it to finish and then RE-READ, which after the answer lands
 * resolves to "in sync" and asks nothing. Deliberately not RxDB's leader
 * election — `waitForLeadership()` never resolves while the leader tab stays
 * open, and a follower that waits forever is a follower whose checkpoints are
 * blocked forever.
 *
 * ## The lease is held across the PROMPT, not just the pull
 *
 * The expensive part of a pass is the player, not the network: a pass that
 * ends in an unanswered offer is exactly the state a second prompt must not
 * be raised during. So the holder keeps renewing until the conflict is
 * answered, and `LEASE_TTL_MS` is short enough that a tab CLOSED mid-prompt
 * hands the question on within seconds rather than wedging the device.
 */

export const RECONCILE_LEASE_KEY = 'pmd.sync.reconcile-lease';

/** How long a lease stays valid without a renewal. */
export const LEASE_TTL_MS = 10_000;
/** Comfortably inside the TTL, so a slow frame does not drop the lease. */
const RENEW_MS = 3_000;
const POLL_MS = 250;
/**
 * A follower waits for the holder, but not indefinitely: past this it goes
 * ahead anyway, which degrades to the old both-tabs-ask behaviour rather than
 * to a tab that never syncs again.
 */
export const LEASE_MAX_WAIT_MS = 30_000;

interface LeaseRecord {
    owner: string;
    expiresAt: number;
}

let ownerSeq = 0;

function newOwnerId(): string {
    const uuid = globalThis.crypto?.randomUUID?.();
    return uuid ?? `tab-${Date.now()}-${++ownerSeq}`;
}

export class ReconcileLease {
    private renewTimer: ReturnType<typeof setInterval> | null = null;

    /** `owner` is injectable so a spec can act as a second tab. */
    constructor(private readonly owner: string = newOwnerId()) {}

    /** True while this instance is the recorded holder. */
    get held(): boolean {
        return this.read()?.owner === this.owner;
    }

    /**
     * Take the lease, or report that another tab has it.
     *
     * localStorage has no compare-and-swap, so the write is followed by a
     * read-back: two tabs writing in the same millisecond both see the last
     * write win, and the loser reports false rather than proceeding as a
     * second holder. Storage being unavailable (private mode, disabled) reads
     * as "acquired" — a device that cannot coordinate must still reconcile.
     */
    acquire(): boolean {
        const now = Date.now();
        const current = this.read();
        if (current && current.owner !== this.owner && current.expiresAt > now) return false;
        if (!this.write(now + LEASE_TTL_MS)) return true;
        if (this.read()?.owner !== this.owner) return false;
        this.startRenewing();
        return true;
    }

    /** Give the lease up. A no-op unless this instance still holds it. */
    release(): void {
        this.stopRenewing();
        if (!this.held) return;
        try {
            localStorage.removeItem(RECONCILE_LEASE_KEY);
        } catch {
            /* it will expire on its own */
        }
    }

    /**
     * Resolve once no other tab holds the lease — because it was released,
     * because it expired, or because `maxWaitMs` ran out.
     *
     * Polling rather than the `storage` event: the event does not fire in the
     * tab that wrote, never fires at all for an EXPIRY (no write happens when
     * a tab dies), and a quarter-second poll against one localStorage key is
     * not a cost worth a second mechanism.
     */
    waitForRelease(maxWaitMs: number = LEASE_MAX_WAIT_MS): Promise<void> {
        if (this.isFree()) return Promise.resolve();
        return new Promise<void>(resolve => {
            const deadline = Date.now() + maxWaitMs;
            const timer = setInterval(() => {
                if (!this.isFree() && Date.now() < deadline) return;
                clearInterval(timer);
                resolve();
            }, POLL_MS);
        });
    }

    private isFree(): boolean {
        const current = this.read();
        return !current || current.owner === this.owner || current.expiresAt <= Date.now();
    }

    private startRenewing(): void {
        if (this.renewTimer) return;
        this.renewTimer = setInterval(() => {
            if (!this.held) {
                this.stopRenewing();
                return;
            }
            this.write(Date.now() + LEASE_TTL_MS);
        }, RENEW_MS);
    }

    private stopRenewing(): void {
        if (!this.renewTimer) return;
        clearInterval(this.renewTimer);
        this.renewTimer = null;
    }

    private read(): LeaseRecord | null {
        try {
            const raw = localStorage.getItem(RECONCILE_LEASE_KEY);
            if (!raw) return null;
            const parsed = JSON.parse(raw) as Partial<LeaseRecord>;
            if (typeof parsed?.owner !== 'string' || typeof parsed.expiresAt !== 'number') {
                return null;
            }
            return { owner: parsed.owner, expiresAt: parsed.expiresAt };
        } catch {
            return null;
        }
    }

    /** False when storage refused the write — the caller then acts alone. */
    private write(expiresAt: number): boolean {
        try {
            localStorage.setItem(
                RECONCILE_LEASE_KEY,
                JSON.stringify({ owner: this.owner, expiresAt } satisfies LeaseRecord),
            );
            return true;
        } catch {
            return false;
        }
    }
}
