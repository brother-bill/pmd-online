/**
 * Play Yard chess sets (design doc 26 §3).
 *
 * No chess-piece art exists in the CDN and none is being drawn, so the board
 * is dressed with Pokémon the player already knows: the guild's Bidoof gang
 * against the town's troublemakers, Team Rascal. The casting is FIXED (not
 * per-save, not random) so two peers see the same board without exchanging
 * a byte about it, and so the pieces stay learnable — "the Loudred is a
 * rook" is the sort of thing you only get to learn once.
 *
 * Art is a courtesy. Every square also carries a keyed label and a Unicode
 * piece glyph, which is what a screen reader and a colour-blind player
 * actually read (WCAG 2.2 AA — no state by colour alone).
 */

/** Piece kinds, in the order the code's numeric encoding uses (1..6). */
export type ChessPieceKind = 'pawn' | 'knight' | 'bishop' | 'rook' | 'queen' | 'king';

export interface ChessSet {
    /** i18n key for the side's name ("the Bidoof Gang"). */
    nameKey: string;
    /** Species + dex number per piece kind (dex drives the sprite path). */
    pieces: Record<ChessPieceKind, { species: string; dexNo: number }>;
}

/** Seat 0 — moves first. The guild's own, led by their Guildmaster. */
export const BIDOOF_GANG: ChessSet = {
    nameKey: 'story.yard.chess.side.gang',
    pieces: {
        pawn: { species: 'Bidoof', dexNo: 399 },
        knight: { species: 'Corphish', dexNo: 341 },
        bishop: { species: 'Sunflora', dexNo: 192 },
        rook: { species: 'Loudred', dexNo: 294 },
        queen: { species: 'Chatot', dexNo: 441 },
        king: { species: 'Wigglytuff', dexNo: 40 },
    },
};

/** Seat 1 — the rascals, who cheat at everything except this. */
export const TEAM_RASCAL: ChessSet = {
    nameKey: 'story.yard.chess.side.rascal',
    pieces: {
        pawn: { species: 'Grimer', dexNo: 88 },
        knight: { species: 'Shuppet', dexNo: 353 },
        bishop: { species: 'Zubat', dexNo: 41 },
        rook: { species: 'Koffing', dexNo: 109 },
        queen: { species: 'Drifblim', dexNo: 426 },
        king: { species: 'Skuntank', dexNo: 435 },
    },
};

/** By seat index. */
export const CHESS_SETS: readonly ChessSet[] = [BIDOOF_GANG, TEAM_RASCAL];

/** Dex numbers a caller must pre-warm to render a full board. */
export const CHESS_SET_DEX_NOS: readonly number[] = CHESS_SETS.flatMap(set =>
    Object.values(set.pieces).map(piece => piece.dexNo),
);
