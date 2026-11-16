/**
 * The Play Yard prize wall (design doc 26 §5).
 *
 * Everything on it is cosmetic or social. That is the design, not an
 * oversight: play tickets are a capped, client-authoritative currency earned
 * from a game you can also play against an NPC, so anything on this wall
 * that touched power would be a power slider with a daily quest attached.
 *
 * Three kinds, all of them things you take back to other people:
 * - `furniture` — a `table:` home object (doc 22) that opens the SAME table
 *   lobby the yard's props do, so a prize you buy is a place to play.
 * - `phrase` — a quick-chat line, which is the only thing the chat system
 *   (T1) lets a player say that they did not have yesterday.
 * - `title` — a tag beside your team name.
 */

export type YardPrizeKind = 'furniture' | 'phrase' | 'title';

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
     * `furniture` only: the game id its `table:` object opens. The home
     * object and the yard prop are the same lobby with different scenery.
     */
    gameId?: string;
    /**
     * `furniture` only: the `FURNITURE_REGISTRY` row the prize hands over.
     * Its `table` names the same game as `gameId` (yard-prizes.spec.ts).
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
        id: 'yard-title-regular',
        kind: 'title',
        nameKey: 'story.yard.prize.title-regular.name',
        blurbKey: 'story.yard.prize.title-regular.blurb',
        cost: 12,
    },
    {
        id: 'yard-title-good-sport',
        kind: 'title',
        nameKey: 'story.yard.prize.title-good-sport.name',
        blurbKey: 'story.yard.prize.title-good-sport.blurb',
        cost: 24,
    },
];

export function getYardPrize(id: string): YardPrize | undefined {
    return YARD_PRIZES.find(prize => prize.id === id);
}

/**
 * Kinds the wall can hand over today. A `title` has nowhere to go yet:
 * nothing in the game grants, stores or shows a title (doc 19 §4's player
 * card carries no slot for one), and taking tickets for a receipt with
 * nothing behind it is the bug `fishing-prizes-placeable.spec.ts` guards the
 * pond against. So the wall lists titles, priced, and says they are not on
 * sale — until a title has an owner, at which point this set grows.
 */
const KINDS_ON_SALE: ReadonlySet<YardPrizeKind> = new Set<YardPrizeKind>(['furniture', 'phrase']);

export function yardPrizeOnSale(prize: YardPrize): boolean {
    return KINDS_ON_SALE.has(prize.kind);
}

/**
 * The grant id a furniture prize is delivered under. Deterministic, so the
 * delivery is once-only however many times the wall re-runs it
 * (`ItemGrantService` refuses a settled id).
 */
export function yardPrizeGrantId(prizeId: string): string {
    return `yard:prize:${prizeId}`;
}
