import { BALANCE } from '../../../shared/config/balance.config';
import { validBet } from '../../../shared/lib/minigames/casino';

export interface SparWager {
    id: string;
    amount: number;
    team: 'a' | 'b';
}

/** One fixed-odds house pool. The host never owns a wager. */
export interface SparPool {
    id: string;
    host: string;
    seats: [string, string];
    revision: number;
    phase: 'open' | 'running' | 'settled' | 'refunded';
    wagers: Record<string, SparWager>;
    winner: 'a' | 'b' | null;
}

export type SparBetMessage =
    | { kind: 'pool'; pool: SparPool }
    | { kind: 'bet'; poolId: string; wager: SparWager };

const identifier = (value: unknown): value is string =>
    typeof value === 'string' && value.length > 0 && value.length <= 128;

export function isSparWager(value: unknown): value is SparWager {
    if (!value || typeof value !== 'object') return false;
    const wager = value as SparWager;
    return (
        identifier(wager.id) && validBet(wager.amount, BALANCE.casino.sparMaxBet) && (wager.team === 'a' || wager.team === 'b')
    );
}

/** Bound and validate all peer JSON before it reaches either ledger. */
export function parseSparBetMessage(value: unknown): SparBetMessage | null {
    if (!value || typeof value !== 'object') return null;
    const message = value as SparBetMessage;
    if (message.kind === 'bet') {
        return identifier(message.poolId) && isSparWager(message.wager) ? message : null;
    }
    if (message.kind !== 'pool' || !message.pool || typeof message.pool !== 'object') return null;
    const pool = message.pool;
    if (
        !identifier(pool.id) ||
        !identifier(pool.host) ||
        !Number.isSafeInteger(pool.revision) ||
        pool.revision < 0 ||
        !Array.isArray(pool.seats) ||
        pool.seats.length !== 2 ||
        !pool.seats.every(identifier) ||
        pool.seats[0] === pool.seats[1] ||
        !['open', 'running', 'settled', 'refunded'].includes(pool.phase) ||
        !['a', 'b', null].includes(pool.winner) ||
        (pool.phase === 'settled' ? pool.winner === null : pool.winner !== null) ||
        !pool.wagers ||
        typeof pool.wagers !== 'object' ||
        Array.isArray(pool.wagers)
    )
        return null;
    const wagers = Object.entries(pool.wagers);
    if (
        wagers.length > 8 ||
        wagers.some(
            ([peer, wager]) =>
                !identifier(peer) ||
                peer === pool.host ||
                pool.seats.includes(peer) ||
                !isSparWager(wager),
        )
    )
        return null;
    return message;
}

export function sameWager(a: SparWager | undefined, b: SparWager): boolean {
    return !!a && a.id === b.id && a.amount === b.amount && a.team === b.team;
}
