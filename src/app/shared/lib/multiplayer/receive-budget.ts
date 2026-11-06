/**
 * Per-peer receive budgets for the party room: a token bucket per sender and
 * channel, and strikes. The party room's twin of `apps/pmd-world`'s
 * `limits.ts` (doc 50 §10.1), which holds the same line for the world relay.
 *
 * A message past its channel's budget is dropped and counts a strike against
 * its sender. Strikes, not an immediate refusal: an honest teammate can
 * overrun a bucket for a moment (a tab waking from background flushes a
 * queue), and one dropped frame costs it nothing. A peer that keeps doing it
 * is not honest, and `strikeLimit` strikes inside `strikeWindowMs` refuse it.
 *
 * Pure: the caller passes the clock and the numbers
 * (`BALANCE.partyReceiveBudgets`), and does the refusing.
 */

export interface BucketSpec {
    /** Tokens added per second. */
    rate: number;
    /** Bucket size: the largest burst allowed after a quiet spell. */
    burst: number;
}

/** One row per channel name, and `default` for every channel without one. */
export type ReceiveBudgetTable = Readonly<Record<string, BucketSpec>> & { readonly default: BucketSpec };

export class TokenBucket {
    private tokens: number;
    private last: number;

    constructor(private readonly spec: BucketSpec, now: number) {
        this.tokens = spec.burst;
        this.last = now;
    }

    /** Spend one token if there is one. */
    take(now: number): boolean {
        const elapsed = Math.max(0, now - this.last) / 1000;
        this.tokens = Math.min(this.spec.burst, this.tokens + elapsed * this.spec.rate);
        this.last = now;
        if (this.tokens < 1) return false;
        this.tokens -= 1;
        return true;
    }
}

/** A sliding window of strike times. */
export class Strikes {
    private readonly times: number[] = [];

    constructor(private readonly limit: number, private readonly windowMs: number) {}

    /** Record one strike; `true` once the limit is reached inside the window. */
    add(now: number): boolean {
        this.times.push(now);
        while (this.times.length > 0 && (this.times[0] ?? now) <= now - this.windowMs) this.times.shift();
        return this.times.length >= this.limit;
    }
}

/**
 * What to do with one inbound message: deliver it, drop it (a strike), or
 * drop it and refuse its sender (the strike that reached the limit).
 */
export type ReceiveVerdict = 'deliver' | 'drop' | 'refuse';

interface PeerBudget {
    buckets: Map<string, TokenBucket>;
    strikes: Strikes;
}

/** Every sender's buckets and strikes in one room. Buckets are made on a channel's first message. */
export class ReceiveBudgets {
    private readonly peers = new Map<string, PeerBudget>();

    constructor(
        private readonly table: ReceiveBudgetTable,
        private readonly strikeLimit: number,
        private readonly strikeWindowMs: number,
    ) {}

    /** The bucket a channel draws from: its own row, else `default`. */
    specFor(channel: string): BucketSpec {
        // Own rows only: a channel named `constructor` is not a budget.
        const own = Object.prototype.hasOwnProperty.call(this.table, channel) ? this.table[channel] : undefined;
        return own ?? this.table.default;
    }

    /** Charge one message from `peerId` on `channel` at `now`. */
    admit(peerId: string, channel: string, now: number): ReceiveVerdict {
        let peer = this.peers.get(peerId);
        if (!peer) {
            peer = { buckets: new Map(), strikes: new Strikes(this.strikeLimit, this.strikeWindowMs) };
            this.peers.set(peerId, peer);
        }
        let bucket = peer.buckets.get(channel);
        if (!bucket) {
            bucket = new TokenBucket(this.specFor(channel), now);
            peer.buckets.set(channel, bucket);
        }
        if (bucket.take(now)) return 'deliver';
        return peer.strikes.add(now) ? 'refuse' : 'drop';
    }

    /** Drop one sender's books (its link left, or it was refused). */
    forget(peerId: string): void {
        this.peers.delete(peerId);
    }

    /** Drop every sender's books (the room closed). */
    clear(): void {
        this.peers.clear();
    }
}
