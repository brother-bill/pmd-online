import { BALANCE } from './balance.config';

/**
 * Who will play you a hand of rock-paper-scissors, and in whose voice
 * (design doc 21 §4; cast contract doc 20 §4.4).
 *
 * A row here is a PERSON, not a difficulty setting. Doc 20 §4.4 makes it a
 * review gate — "no NPC enters the game without a want and a grudge" — so
 * every row carries both in its comment and both are audible in its lines.
 * The mechanical half of a row is one number (`tellBias`, how often they
 * honour the throw they announced); everything else that makes an opponent
 * feel like an opponent is the i18n subtree under `keyBase`.
 *
 * `scripts/validate-story-keys.ts` reads the `keyBase` values out of this
 * file and requires every suffix in `RPS_LINE_SUFFIXES` to resolve in
 * en.json — an opponent added without their lines fails the content gate
 * instead of shipping raw keys into somebody's mouth.
 *
 * Sibling of, and deliberately not merged with, `yard-personas.ts`: a Play
 * Yard persona is a `brain` that picks a move on a board (doc 26 §4), and
 * rock-paper-scissors has no board and no legal-move set to pick from. What
 * they share is the discipline, not the type.
 */

/**
 * Line suffixes every opponent must provide under its `keyBase`.
 *
 * Named from the PLAYER's point of view, matching `RpsOutcome` exactly, so
 * a line is looked up as `${keyBase}.round-${outcome}` with no mapping table
 * in between. `round-win` is therefore the line they say when THEY lost the
 * round, which is the line worth writing well.
 */
export const RPS_LINE_SUFFIXES = [
    /** Their name, as the dialog's speaker plate. */
    'name',
    /** Opener, said once when the set is offered. */
    'greet',
    /** The tell. Takes `{{throw}}` — the throw they are leaning on today. */
    'tell',
    /** Standing line above the three choices, while you are deciding. */
    'taunt',
    'round-win',
    'round-loss',
    'round-draw',
    'set-win',
    'set-loss',
    /** Their pitch for another set. */
    'again',
] as const;

export type RpsLineSuffix = (typeof RPS_LINE_SUFFIXES)[number];

export interface RpsOpponentDef {
    id: string;
    species: string;
    /** Padded dex id, for the portrait/sprite the hub station mans. */
    dexNo: number;
    /** Root of this opponent's i18n subtree — `${keyBase}.greet` and friends. */
    keyBase: string;
    /**
     * How often they actually play the throw they announced (0..1).
     * Defaults to `BALANCE.rpsTellBias`; a row overrides it only when the
     * CHARACTER is different, never to make a harder tier.
     */
    tellBias: number;
}

export const RPS_OPPONENTS: readonly RpsOpponentDef[] = [
    {
        // Loudred. Wants to be taken seriously — for his volume to stop
        // being the whole joke about him; dislikes Wobbuffet, who keeps
        // asking him to hold it down while the quiz tent is asking
        // questions, two lawns east of this one.
        //
        // He took this seat on 2026-09-20. It was Munchlax, who also fronted
        // the Play Yard notice 272 px away and the square's party post a map
        // south — one species running a lobby and two unrelated games, which
        // is the duplication the owner reported. Munchlax kept the yard (see
        // `guild-grounds-stations.ts` for why that one), and the hand game
        // needed someone whose tell is honest for a reason of their own.
        //
        // Loudred is that, and arguably more legibly than Munchlax was: doc
        // 21 §4's design is that the announced throw is mostly the real one
        // and a player who LISTENS beats him. Munchlax couldn't lie because
        // he was bad at it. Loudred can't because he has no quiet setting —
        // he is not confiding the throw, he is simply unable to think it
        // without saying it at volume. Same mechanic, same `tellBias`, and
        // the want ("listen to me") is now the same act the mechanic rewards.
        id: 'loudred',
        species: 'Loudred',
        dexNo: 294,
        keyBase: 'story.rps.opponent.loudred',
        tellBias: BALANCE.rpsTellBias,
    },
];

export function getRpsOpponent(id: string): RpsOpponentDef | undefined {
    return RPS_OPPONENTS.find(opponent => opponent.id === id);
}

/** The opponent a caller gets when it doesn't name one. */
export const DEFAULT_RPS_OPPONENT = RPS_OPPONENTS[0];
