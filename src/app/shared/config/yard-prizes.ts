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
}

export const YARD_PRIZES: readonly YardPrize[] = [
    {
        id: 'yard-table-gummi',
        kind: 'furniture',
        nameKey: 'story.yard.prize.table-gummi.name',
        blurbKey: 'story.yard.prize.table-gummi.blurb',
        cost: 18,
        gameId: 'gummi-drop',
    },
    {
        id: 'yard-table-chess',
        kind: 'furniture',
        nameKey: 'story.yard.prize.table-chess.name',
        blurbKey: 'story.yard.prize.table-chess.blurb',
        cost: 30,
        gameId: 'chess',
    },
    {
        id: 'yard-table-memory',
        kind: 'furniture',
        nameKey: 'story.yard.prize.table-memory.name',
        blurbKey: 'story.yard.prize.table-memory.blurb',
        cost: 18,
        gameId: 'concentration',
    },
    {
        id: 'yard-phrase-good-game',
        kind: 'phrase',
        nameKey: 'story.yard.prize.phrase-good-game.name',
        blurbKey: 'story.yard.prize.phrase-good-game.blurb',
        cost: 6,
    },
    {
        id: 'yard-phrase-your-move',
        kind: 'phrase',
        nameKey: 'story.yard.prize.phrase-your-move.name',
        blurbKey: 'story.yard.prize.phrase-your-move.blurb',
        cost: 6,
    },
    {
        id: 'yard-phrase-rematch',
        kind: 'phrase',
        nameKey: 'story.yard.prize.phrase-rematch.name',
        blurbKey: 'story.yard.prize.phrase-rematch.blurb',
        cost: 9,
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
