import { getPersona } from '../../../features/town/config/yard-personas';
import type { YardPersona } from '../../../features/town/config/yard-personas';
import { gameplayRng, withSeededRng } from '../../../features/dungeon/lib/rng';
import { CHESS } from './chess/chess';
import { CONCENTRATION } from './concentration';
import { GUMMI_DROP } from './gummi-drop';
import type { MinigameDef } from './minigame-def';
import { isLegalMove } from './minigame-def';

/**
 * The Play Yard's launch line-up (design doc 26 §3) plus the one harness
 * that lets a persona take a turn.
 *
 * Doc 26 lists six more games as a backlog; none of them are built here on
 * purpose — the point of this ticket is that adding the seventh is a data
 * change against `MinigameDef` and not a protocol change.
 */

/** Registry entry: the def plus the bits the yard's furniture needs. */
export interface YardGame {
    def: MinigameDef<never, never>;
    /** i18n key for the table's name on the prop and in the lobby. */
    nameKey: string;
    /** i18n key for the one-line "how this works" in the lobby. */
    blurbKey: string;
}

/**
 * Registered by id. The `never` generics are the honest type for a
 * heterogeneous registry: callers that need the concrete pair import the def
 * directly, and everything generic (the table protocol, the dialog, the
 * persona harness) only ever passes state straight back into the same def.
 */
export const YARD_GAMES: Readonly<Record<string, YardGame>> = {
    chess: {
        def: CHESS as unknown as MinigameDef<never, never>,
        nameKey: 'story.yard.game.chess.name',
        blurbKey: 'story.yard.game.chess.blurb',
    },
    'gummi-drop': {
        def: GUMMI_DROP as unknown as MinigameDef<never, never>,
        nameKey: 'story.yard.game.gummi.name',
        blurbKey: 'story.yard.game.gummi.blurb',
    },
    concentration: {
        def: CONCENTRATION as unknown as MinigameDef<never, never>,
        nameKey: 'story.yard.game.memory.name',
        blurbKey: 'story.yard.game.memory.blurb',
    },
};

export const YARD_GAME_IDS = Object.keys(YARD_GAMES);

export function getYardGame(id: string): YardGame | undefined {
    return YARD_GAMES[id];
}

/**
 * Ask a persona for its move.
 *
 * Two guarantees the callers rely on:
 *
 * - **Seeded.** The stream is derived from the table seed and the ply, run
 *   inside `withSeededRng` so the persona never touches the global stream a
 *   parked dungeon run may be sitting on — and so a persona game replays
 *   move-for-move in a test.
 * - **Legal or nothing.** The result is re-checked against `def.legal()`
 *   before it is handed back. A persona bug becomes "the NPC passes",
 *   which is visible, instead of "the host silently drops the intent",
 *   which is not.
 */
export function personaMove<S, M>(
    persona: YardPersona,
    def: MinigameDef<S, M>,
    state: S,
    seat: number,
    seed: number,
    ply: number,
): M | null {
    // Mix the ply in so consecutive turns don't replay the same draw.
    const streamSeed = (Math.imul(seed | 0, 16777619) ^ (ply + 0x9e3779b9)) | 0;
    const move = withSeededRng(streamSeed, () => persona.brain(def, state, seat, gameplayRng));
    if (move === null || move === undefined) return null;
    return isLegalMove(def, state, seat, move) ? move : null;
}

/** Convenience for callers holding only the persona id. */
export function personaMoveById<S, M>(
    personaId: string,
    def: MinigameDef<S, M>,
    state: S,
    seat: number,
    seed: number,
    ply: number,
): M | null {
    const persona = getPersona(personaId);
    return persona ? personaMove(persona, def, state, seat, seed, ply) : null;
}
