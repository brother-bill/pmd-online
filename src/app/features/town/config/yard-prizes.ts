/**
 * The Play Yard prize wall (design doc 26 §5).
 *
 * Everything on it is cosmetic or social. That is the design, not an
 * oversight: play tickets are a capped, client-authoritative currency earned
 * from a game you can also play against an NPC, so anything on this wall
 * that touched power would be a power slider with a daily quest attached.
 *
 * Two kinds, both of them things you take back to other people:
 * - `furniture` — a home piece (doc 22). The three tables are `table:`
 *   objects that open the SAME lobby the yard's props do, so a prize you buy
 *   is a place to play; the rest are prize-only pieces nothing else hands out
 *   (doc 43 §1.3).
 * - `phrase` — a quick-chat line, which is the only thing the chat system
 *   (T1) lets a player say that they did not have yesterday.
 */

import { isRefundedFurniture } from '../../../shared/config/furniture-swaps.config';

export type YardPrizeKind = 'furniture' | 'phrase';

export interface YardPrize {
    id: string;
    kind: YardPrizeKind;
    /** i18n key for the prize's name on the wall. */
    nameKey: string;
    /** i18n key for the one-line description. */
    blurbKey: string;
    /** Play tickets. */
    cost: number;
    /**
     * A table only: the game id its `table:` object opens. The home object
     * and the yard prop are the same lobby with different scenery. Absent on
     * a piece that is not a table.
     */
    gameId?: string;
    /**
     * `furniture` only: the `FURNITURE_REGISTRY` row the prize hands over.
     * Its `table` names the same game as `gameId`, or none when `gameId` is
     * absent (yard-prizes.spec.ts).
     */
    furnitureId?: string;
    /**
     * `phrase` only: the full Quick Chat id (`social.good-game`) it unlocks
     * — a `QUICK_CHAT_GROUPS` row that is not in the base set.
     */
    phraseId?: string;
}

export const YARD_PRIZES: readonly YardPrize[] = [
    {
        id: 'yard-table-gummi',
        kind: 'furniture',
        nameKey: 'story.yard.prize.table-gummi.name',
        blurbKey: 'story.yard.prize.table-gummi.blurb',
        cost: 18,
        gameId: 'gummi-drop',
        furnitureId: 'gummi_table',
    },
    {
        id: 'yard-table-chess',
        kind: 'furniture',
        nameKey: 'story.yard.prize.table-chess.name',
        blurbKey: 'story.yard.prize.table-chess.blurb',
        cost: 30,
        gameId: 'chess',
        furnitureId: 'chess_table',
    },
    {
        id: 'yard-table-memory',
        kind: 'furniture',
        nameKey: 'story.yard.prize.table-memory.name',
        blurbKey: 'story.yard.prize.table-memory.blurb',
        cost: 18,
        gameId: 'concentration',
        furnitureId: 'card_table',
    },
    {
        id: 'yard-phrase-good-game',
        kind: 'phrase',
        nameKey: 'story.yard.prize.phrase-good-game.name',
        blurbKey: 'story.yard.prize.phrase-good-game.blurb',
        cost: 6,
        phraseId: 'social.good-game',
    },
    {
        id: 'yard-phrase-your-move',
        kind: 'phrase',
        nameKey: 'story.yard.prize.phrase-your-move.name',
        blurbKey: 'story.yard.prize.phrase-your-move.blurb',
        cost: 6,
        phraseId: 'social.your-move',
    },
    {
        id: 'yard-phrase-rematch',
        kind: 'phrase',
        nameKey: 'story.yard.prize.phrase-rematch.name',
        blurbKey: 'story.yard.prize.phrase-rematch.blurb',
        cost: 9,
        phraseId: 'social.rematch',
    },
    {
        id: 'yard-piece-bidoof-plaque',
        kind: 'furniture',
        nameKey: 'story.yard.prize.bidoof-plaque.name',
        blurbKey: 'story.yard.prize.bidoof-plaque.blurb',
        cost: 12,
        furnitureId: 'bidoof_plaque',
    },
    {
        id: 'yard-piece-fish-mount',
        kind: 'furniture',
        nameKey: 'story.yard.prize.fish-mount.name',
        blurbKey: 'story.yard.prize.fish-mount.blurb',
        cost: 15,
        furnitureId: 'fish_mount',
    },
    {
        id: 'yard-piece-lantern-stone',
        kind: 'furniture',
        nameKey: 'story.yard.prize.lantern-stone.name',
        blurbKey: 'story.yard.prize.lantern-stone.blurb',
        cost: 20,
        furnitureId: 'lantern_stone',
    },
    {
        id: 'yard-piece-punching-bag',
        kind: 'furniture',
        nameKey: 'story.yard.prize.punching-bag.name',
        blurbKey: 'story.yard.prize.punching-bag.blurb',
        cost: 24,
        furnitureId: 'punching_bag',
    },
];

/** What the wall offers: a piece the conversion only pays back has left it. `YARD_PRIZES` keeps it, for whoever is still owed one. */
export function yardPrizesOffered(): readonly YardPrize[] {
    return YARD_PRIZES.filter(prize => !isRefundedFurniture(prize.furnitureId));
}

export function getYardPrize(id: string): YardPrize | undefined {
    return YARD_PRIZES.find(prize => prize.id === id);
}

/**
 * The grant id a furniture prize is delivered under. Deterministic, so the
 * delivery is once-only however many times the wall re-runs it
 * (`ItemGrantService` refuses a settled id).
 */
export function yardPrizeGrantId(prizeId: string): string {
    return `yard:prize:${prizeId}`;
}
