import { DestroyRef, Injectable, computed, inject, signal } from '@angular/core';
import { PartySessionService } from './party-session.service';
import { SaveService } from '../save/save.service';
import { SyncService } from '../sync/sync.service';
import type { PmdProfile } from '../database/database.service';
import { BALANCE } from '../../../shared/config/balance.config';
import { validBet } from '../../../shared/lib/minigames/casino';
import { isSparWager, sameWager } from '../../../shared/lib/multiplayer/spar-betting';
import { electHost } from '../../../shared/lib/multiplayer/host-election';
import type {
    SparBetMessage,
    SparPool,
    SparWager,
} from '../../../shared/lib/multiplayer/spar-betting';
import type { DojoRuleset } from '../../../shared/lib/multiplayer/dojo-ruleset';
import type { FloorSimState } from '../../../shared/lib/multiplayer/floor-state';

const RECEIPT_KEY = 'casino.spar.v1';
export interface SparBetReceipt {
    poolId: string;
    wager: SparWager;
    status: 'pending' | 'win' | 'loss' | 'refund';
    payout: number;
}

function readReceipt(profile: PmdProfile): SparBetReceipt | null {
    const raw = profile.settings?.[RECEIPT_KEY];
    if (raw === undefined) return null;
    if (typeof raw !== 'string') throw new Error('Invalid spar receipt');
    const receipt = JSON.parse(raw) as SparBetReceipt | null;
    if (
        !receipt ||
        typeof receipt.poolId !== 'string' ||
        !receipt.poolId ||
        !isSparWager(receipt.wager) ||
        !['pending', 'win', 'loss', 'refund'].includes(receipt.status) ||
        !Number.isSafeInteger(receipt.payout) ||
        receipt.payout < 0
    )
        throw new Error('Invalid spar receipt');
    return receipt;
}

/**
 * Casino's atomic profile money path, with a host-accepted spectator wager.
 * No debit depends on delivery: reserve locally, send once, then either find
 * the EXACT wager in the host's final book or refund it. See docs/design/38-spar-betting.md.
 */
@Injectable({ providedIn: 'root' })
export class SparBettingService {
    private readonly session = inject(PartySessionService);
    private readonly save = inject(SaveService);
    private readonly sync = inject(SyncService);
    readonly pool = signal<SparPool | null>(null);
    readonly receipt = signal<SparBetReceipt | null>(null);
    readonly money = signal(0);
    readonly error = signal(false);
    readonly ready = signal(false);
    private readonly retired = new Set<string>();
    private timer?: ReturnType<typeof setTimeout>;
    private rules?: string;
    private arenaFloor?: number;
    private readonly initialized: Promise<void>;

    readonly isHost = computed(
        () =>
            this.session.isActive() &&
            electHost([this.session.selfId, ...this.session.peers().map(p => p.peerId)]) ===
                this.session.selfId,
    );
    readonly active = computed(() => {
        const phase = this.pool()?.phase;
        return phase === 'open' || phase === 'running';
    });

    constructor() {
        // A reload cannot rejoin the old transport identity. Its unclosed reservation
        // is a disconnect refund, atomically persisted before another wager is allowed.
        this.initialized = this.recover().catch(() => {
            this.error.set(true);
        });
        this.session.onSparBetMessage = (message, from) => this.receive(message, from);
        this.session.onSparDisconnect = peer => {
            const pool = this.pool();
            if (
                pool &&
                (peer === this.session.selfId ||
                    peer === pool.host ||
                    pool.seats.includes(peer) ||
                    Object.prototype.hasOwnProperty.call(pool.wagers, peer))
            )
                this.cancel();
        };
        this.session.onSparArenaState = (id, state) => this.arenaState(id, state);
        inject(DestroyRef).onDestroy(() => clearTimeout(this.timer));
    }

    private async recover(): Promise<void> {
        await this.finish(null);
        await this.refresh();
        this.ready.set(true);
    }

    async refresh(): Promise<void> {
        const profile = await this.save.getProfile();
        this.receipt.set(readReceipt(profile));
        this.money.set(profile.money);
    }

    canBet(): boolean {
        const pool = this.pool();
        return (
            this.ready() &&
            !!pool &&
            pool.phase === 'open' &&
            this.connected(pool) &&
            this.session.selfId !== pool.host &&
            !pool.seats.includes(this.session.selfId) &&
            this.receipt()?.poolId !== pool.id &&
            this.receipt()?.status !== 'pending'
        );
    }

    open(seats: readonly string[], rules: DojoRuleset): boolean {
        if (
            !this.ready() ||
            !this.isHost() ||
            this.active() ||
            rules.mode !== '1v1' ||
            rules.bestOf !== 1 ||
            seats.length !== 2 ||
            seats[0] === seats[1]
        )
            return false;
        const pool: SparPool = {
            id: crypto.randomUUID(),
            host: this.session.selfId,
            seats: [seats[0], seats[1]],
            revision: 0,
            phase: 'open',
            wagers: {},
            winner: null,
        };
        if (!this.connected(pool)) return false;
        this.rules = JSON.stringify(rules);
        this.arenaFloor = undefined;
        this.install(pool);
        this.publish();
        return true;
    }

    /** Called synchronously after the ticket spend, BEFORE dojoStart. */
    lock(seats: readonly string[], rules: DojoRuleset): string | null {
        const pool = this.pool();
        if (
            !pool ||
            pool.phase !== 'open' ||
            pool.host !== this.session.selfId ||
            !this.connected(pool) ||
            JSON.stringify(seats) !== JSON.stringify(pool.seats) ||
            JSON.stringify(rules) !== this.rules
        )
            return null;
        this.pool.set({ ...pool, phase: 'running', revision: pool.revision + 1 });
        this.publish();
        return pool.id;
    }

    async bet(team: 'a' | 'b', amount: number): Promise<boolean> {
        await this.initialized;
        if (!this.canBet() || !validBet(amount, BALANCE.casino.sparMaxBet) || !['a', 'b'].includes(team)) return false;
        const pool = this.pool()!;
        const wager: SparWager = { id: crypto.randomUUID(), amount, team };
        const ok = await this.save.mutateProfile(profile => {
            const previous = readReceipt(profile);
            if (
                !this.canBet() ||
                this.pool()?.id !== pool.id ||
                previous?.poolId === pool.id ||
                previous?.status === 'pending' ||
                profile.money < amount ||
                !Number.isSafeInteger(profile.money - amount)
            )
                return { patch: {}, result: false };
            const receipt: SparBetReceipt = {
                poolId: pool.id,
                wager,
                status: 'pending',
                payout: 0,
            };
            return {
                patch: {
                    money: profile.money - amount,
                    settings: { ...profile.settings, [RECEIPT_KEY]: JSON.stringify(receipt) },
                },
                result: true,
            };
        });
        if (ok) {
            this.sync.markDirty();
            // The host may have locked/cancelled while storage was committing.
            if (
                this.pool()?.id === pool.id &&
                this.pool()?.phase === 'open' &&
                this.connected(pool)
            ) {
                this.session.sendSparBet({ kind: 'bet', poolId: pool.id, wager });
            } else await this.finish(null);
        }
        await this.refresh();
        return ok;
    }

    cancel(): void {
        const pool = this.pool();
        if (!pool || !this.active()) return;
        this.pool.set({ ...pool, phase: 'refunded', winner: null, revision: pool.revision + 1 });
        this.retired.add(pool.id);
        clearTimeout(this.timer);
        this.publish();
        this.settle();
    }

    private connected(pool: SparPool): boolean {
        const known = new Set([this.session.selfId, ...this.session.peers().map(p => p.peerId)]);
        return this.session.isActive() && [pool.host, ...pool.seats].every(id => known.has(id));
    }

    private receive(message: SparBetMessage, from: string): void {
        const current = this.pool();
        if (message.kind === 'bet') {
            if (
                !current ||
                current.host !== this.session.selfId ||
                current.phase !== 'open' ||
                message.poolId !== current.id ||
                from === current.host ||
                current.seats.includes(from) ||
                !this.connected(current) ||
                !this.session.peers().some(p => p.peerId === from) ||
                Object.prototype.hasOwnProperty.call(current.wagers, from)
            )
                return;
            this.pool.set({
                ...current,
                revision: current.revision + 1,
                wagers: { ...current.wagers, [from]: message.wager },
            });
            this.publish();
            return;
        }
        const next = message.pool;
        if (
            from !== next.host ||
            from === this.session.selfId ||
            this.retired.has(next.id) ||
            !this.connected(next)
        )
            return;
        if (current?.id === next.id) {
            if (
                from !== current.host ||
                next.revision <= current.revision ||
                JSON.stringify(current.seats) !== JSON.stringify(next.seats) ||
                !this.active() ||
                (current.phase === 'running' && next.phase === 'open')
            )
                return;
        } else {
            const host = electHost([
                this.session.selfId,
                ...this.session.peers().map(p => p.peerId),
            ]);
            if (this.active() || next.phase !== 'open' || from !== host) return;
            this.install(next);
        }
        this.pool.set(next);
        if (next.phase === 'settled' || next.phase === 'refunded') {
            this.retired.add(next.id);
            clearTimeout(this.timer);
            this.settle();
        } else if (next.phase === 'running') {
            // Missing host acceptance at lock means the one-shot intent was lost.
            this.settle();
        }
    }

    private install(pool: SparPool): void {
        const previous = this.pool();
        if (previous) this.retired.add(previous.id);
        clearTimeout(this.timer);
        this.pool.set(pool);
        this.timer = setTimeout(() => this.cancel(), BALANCE.casino.sparPoolLifetimeMs);
    }

    private publish(): void {
        const pool = this.pool();
        if (pool?.host === this.session.selfId) this.session.sendSparBet({ kind: 'pool', pool });
    }

    /** Only the original host's matching arena may settle the pool. */
    private arenaState(id: string, state: FloorSimState | null): void {
        const pool = this.pool();
        if (!pool || pool.id !== id || pool.phase !== 'running') return;
        if (!state || state.hostId !== pool.host || !this.connected(pool)) {
            this.cancel();
            return;
        }
        if (pool.host !== this.session.selfId) return;
        const match = state.match;
        if (
            !match ||
            match.game !== 1 ||
            JSON.stringify(match.seats) !== JSON.stringify(pool.seats) ||
            JSON.stringify(match.ruleset) !== this.rules ||
            (this.arenaFloor !== undefined && this.arenaFloor !== state.floor)
        ) {
            this.cancel();
            return;
        }
        this.arenaFloor = state.floor;
        if (match.forfeited.length) {
            this.cancel();
            return;
        }
        if (!match.result) return;
        const winner = match.result.winnerTeam;
        if (match.result.reason === 'forfeit' || (winner !== 'a' && winner !== 'b')) {
            this.cancel();
            return;
        }
        this.pool.set({ ...pool, phase: 'settled', winner, revision: pool.revision + 1 });
        this.retired.add(pool.id);
        clearTimeout(this.timer);
        this.publish();
        this.settle();
    }

    private settle(): void {
        void this.initialized
            .then(() => this.finish(this.pool()))
            .then(() => this.refresh())
            .catch(() => this.error.set(true));
    }

    /** Receipt and payout share CasinoService's serialized profile transaction. */
    private async finish(pool: SparPool | null): Promise<void> {
        const changed = await this.save.mutateProfile(profile => {
            const receipt = readReceipt(profile);
            if (!receipt || receipt.status !== 'pending') return { patch: {}, result: false };
            const accepted =
                pool?.id === receipt.poolId &&
                sameWager(pool.wagers[this.session.selfId], receipt.wager);
            if (accepted && (pool.phase === 'open' || pool.phase === 'running'))
                return { patch: {}, result: false };
            const status =
                !accepted || pool.phase !== 'settled'
                    ? 'refund'
                    : pool.winner === receipt.wager.team
                    ? 'win'
                    : 'loss';
            const multiplier =
                status === 'refund'
                    ? BALANCE.casino.pushReturn
                    : status === 'win'
                    ? BALANCE.casino.winReturn
                    : BALANCE.casino.lossReturn;
            const payout = receipt.wager.amount * multiplier;
            const money = profile.money + payout;
            if (!Number.isSafeInteger(money)) throw new Error('Invalid spar payout');
            return {
                patch: {
                    money,
                    settings: {
                        ...profile.settings,
                        [RECEIPT_KEY]: JSON.stringify({ ...receipt, status, payout }),
                    },
                },
                result: true,
            };
        });
        if (changed) this.sync.markDirty();
    }
}
