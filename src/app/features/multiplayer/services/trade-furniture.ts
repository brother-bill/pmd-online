import { InjectionToken, signal, type Signal } from '@angular/core';
import type { TradeFurnitureStop } from '../lib/trade-protocol';

/** One ware the player can put on the table: only what stands and hangs nowhere. */
export interface TradePiece {
    readonly ware: string;
    readonly name: string;
    /** How many are free to give. */
    readonly free: number;
}

/** A side of a trade as wares and how many of each. */
export type TradeWares = readonly (readonly [ware: string, count: number])[];

/** What a move of a trade does to the home: mine leaves, theirs comes, mine comes back. */
export type TradeMove = 'out' | 'in' | 'back';

/**
 * The packs' home as a trade reaches it. The home is a later feature than
 * this one, so it is a seam: `provideTradeFurniture()` has the real side.
 *
 * Each move is ONE write of the home's record, with the trade's id in it, so
 * it is done wholly or not at all and never twice (doc 54 §12.2).
 */
export interface TradeFurniture {
    /** Whether this game trades furniture at all. */
    readonly on: () => boolean;
    /** What the player can give; null until `load`, or when the packs' lists cannot be had. */
    readonly pieces: Signal<readonly TradePiece[] | null>;
    /** The home's rooms are being changed: nothing of it can be given till that is over. */
    readonly decorating: Signal<boolean>;
    readonly load: () => Promise<void>;
    readonly name: (ware: string) => string;
    readonly picture: (ware: string) => string | null;
    readonly stopFor: (wares: TradeWares) => Promise<TradeFurnitureStop | null>;
    /** Take them out of the home, all or none. True as well when this trade already did. */
    readonly take: (trade: string, wares: TradeWares) => Promise<boolean>;
    readonly give: (trade: string, move: 'in' | 'back', wares: TradeWares) => Promise<void>;
    readonly moved: (trade: string, move: TradeMove) => Promise<boolean>;
}

export const TRADE_FURNITURE = new InjectionToken<TradeFurniture>('TRADE_FURNITURE', {
    providedIn: 'root',
    factory: () => ({
        on: () => false,
        pieces: signal(null),
        decorating: signal(false),
        load: async () => undefined,
        name: ware => ware,
        picture: () => null,
        stopFor: async () => 'unknown' as const,
        take: async () => false,
        // Never quietly lost: the row stays open, and a game that has the home finishes it.
        give: () => Promise.reject(new Error('no home to bring traded furniture to')),
        moved: async () => false,
    }),
});
