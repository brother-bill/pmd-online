import { Injectable, computed, signal } from '@angular/core';
import { FRIEND_PLOT_CONFIG } from '@singularity/pmd-contracts';
import { loanedCounts, loanHosts } from '../lib/plot-loans';
import type { LoanDeed } from '../lib/plot-loans';

/** One deed as `GET /pmd/plots/mine` lists it, as far as the loan reads it. */
export interface ListedDeed {
    readonly host: { readonly userId: number; readonly teamName: string; readonly alias: string };
    readonly slot: number;
    readonly placed: readonly { readonly furnitureId: string }[];
}

/** One account's offline copy of its deeds' pieces. */
const STORAGE_PREFIX = 'pmd-plot-loans:';

/**
 * The furniture loan's memory (design doc 22 §6.4): which pieces stand on
 * which friend's plot, as `GET /pmd/plots/mine` last said, kept per account
 * in localStorage so the count is still right offline.
 *
 * Deliberately dependency-free. `PlotRefundsService` (the network) writes
 * here; the home editor and the storage dialog read here.
 * None of those readers has to pull an auth client in just to subtract a
 * number, and a spec of any of them gets an empty loan for free.
 *
 * The arithmetic is `features/home/lib/plot-loans.ts`; this is only the list.
 */
@Injectable({ providedIn: 'root' })
export class PlotLoansService {
    private readonly _deeds = signal<readonly LoanDeed[]>([]);
    private userId: number | null = null;

    /** My deeds' pieces: the last verified list, or its offline copy. */
    readonly deeds = this._deeds.asReadonly();
    /** Pieces on loan, by furniture id, across every deed. */
    readonly loaned = computed(() => loanedCounts(this._deeds()));

    /** The signed-in account changed: show that account's copy, or none. */
    useAccount(userId: number | null): void {
        if (userId === this.userId) return;
        this.userId = userId;
        this._deeds.set(userId === null ? [] : readCache(userId));
    }

    /** A verified `GET /pmd/plots/mine`: remember it, here and offline. */
    record(userId: number, deeds: readonly ListedDeed[]): void {
        const compact: LoanDeed[] = deeds.map(deed => ({
            host: { userId: deed.host.userId, name: deed.host.teamName || deed.host.alias },
            slot: deed.slot,
            placed: deed.placed.map(item => ({ furnitureId: item.furnitureId })),
        }));
        this.userId = userId;
        this._deeds.set(compact);
        try {
            localStorage.setItem(STORAGE_PREFIX + userId, JSON.stringify(compact));
        } catch {
            // A full or blocked storage loses only the offline copy.
        }
    }

    /** Where one piece is on loan, host by host. */
    hostsFor(furnitureId: string): { name: string; count: number }[] {
        return loanHosts(this._deeds(), furnitureId);
    }
}

/**
 * Read back, never trusted: a copy written by another build (or by hand)
 * becomes the rows that still make sense, and anything else becomes none.
 */
function readCache(userId: number): LoanDeed[] {
    let raw: unknown;
    try {
        raw = JSON.parse(localStorage.getItem(STORAGE_PREFIX + userId) ?? '[]');
    } catch {
        return [];
    }
    if (!Array.isArray(raw)) return [];
    const deeds: LoanDeed[] = [];
    for (const row of raw.slice(0, FRIEND_PLOT_CONFIG.maxDeedsPerPlayer)) {
        if (typeof row !== 'object' || row === null) continue;
        const { host, slot, placed } = row as Record<string, unknown>;
        if (typeof host !== 'object' || host === null || !Number.isSafeInteger(slot) || !Array.isArray(placed)) continue;
        const { userId: hostId, name } = host as Record<string, unknown>;
        if (!Number.isSafeInteger(hostId) || typeof name !== 'string') continue;
        deeds.push({
            host: { userId: hostId as number, name },
            slot: slot as number,
            placed: placed.slice(0, FRIEND_PLOT_CONFIG.maxPlacedPerPlot)
                .filter((item): item is { furnitureId: string } =>
                    typeof item === 'object' && item !== null && typeof (item as Record<string, unknown>)['furnitureId'] === 'string')
                .map(item => ({ furnitureId: item.furnitureId })),
        });
    }
    return deeds;
}
