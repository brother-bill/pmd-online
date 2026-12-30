import { isRecord } from '../util/is-record';
import { isSpotSeed } from '../sprites/spinda-spots/spot-pattern';

/**
 * The mark of a Pokémon that wants to join (owner 2026-12-29): two heads, from
 * the HUD's own icons (`HUD_ICON_PATHS`). The log line and the question wear the
 * same one. Decoration: the words beside it say it.
 */
export const RECRUIT_ASK_ICON = 'coop';

/** One shiny of a run: the floor it stood on, and the coat draw that made it shiny (`EnemyEntity.coatDraw`). */
export interface ShinyCoat {
    floor: number;
    draw: number;
}

/**
 * A beaten shiny, or a mini boss of the Pit (`PIT_MINI_BOSS_DRAW`), whose
 * question ("wants to join") has no answer yet, as the parked run keeps it (`PmdRunState.recruitAsks`): who asks, as it stood when
 * it fell, and the tile it fell on. Written in the same write that marks the
 * shiny as knocked out, and taken off once the player has answered, so a
 * page that closes in between asks again on the resume.
 */
export interface PmdRecruitAsk extends ShinyCoat {
    species: string;
    level: number;
    moves: string[];
    x: number;
    y: number;
    /** A wild Spinda's spot seed: the recruit keeps its spots. */
    spotSeed?: number;
}

/**
 * The `draw` that names the Pit's mini boss of a floor (doc 103 §2.3), whose
 * coat is no draw of the floor's: the highest a parked row holds, which no
 * floor's own spawns reach. Its question is any boss's, in either coat.
 */
export const PIT_MINI_BOSS_DRAW = 100000;

/** The most open questions a parked row holds (`pmdRunStateSchema.recruitAsks`). */
export const RUN_RECRUIT_ASKS_MAX = 16;
/** The most moves one of them names. */
export const RECRUIT_ASK_MOVES_MAX = 4;

export function isSameCoat(a: ShinyCoat, b: ShinyCoat): boolean {
    return a.floor === b.floor && a.draw === b.draw;
}

/** `asks` with `ask` as the newest; the same shiny is never listed twice. */
export function withRecruitAsk(asks: readonly PmdRecruitAsk[], ask: PmdRecruitAsk): PmdRecruitAsk[] {
    if (asks.length >= RUN_RECRUIT_ASKS_MAX || asks.some(open => isSameCoat(open, ask))) return [...asks];
    return [...asks, ask];
}

export function withoutRecruitAsk(asks: readonly PmdRecruitAsk[], coat: ShinyCoat): PmdRecruitAsk[] {
    return asks.filter(open => !isSameCoat(open, coat));
}

/** A stored list read back as `pmdRunStateSchema` bounds it; an entry that does not read is left out, and no entry is no list. */
export function recruitAsksOf(value: unknown): PmdRecruitAsk[] | undefined {
    if (!Array.isArray(value)) return undefined;
    const asks = (value as unknown[]).reduce<PmdRecruitAsk[]>((read, entry) => {
        const ask = recruitAskOf(entry);
        return ask ? withRecruitAsk(read, ask) : read;
    }, []);
    return asks.length > 0 ? asks : undefined;
}

function recruitAskOf(value: unknown): PmdRecruitAsk | null {
    if (!isRecord(value)) return null;
    const { species, level, moves, floor, draw, x, y, spotSeed } = value;
    if (!isName(species) || !Array.isArray(moves) || moves.length > RECRUIT_ASK_MOVES_MAX || !moves.every(isName)) return null;
    if (!isWhole(level, 1, 100) || !isWhole(floor, 1, 100000) || !isWhole(draw, 0, 100000)) return null;
    if (!isWhole(x, 0, 1000) || !isWhole(y, 0, 1000)) return null;
    return { species, level, moves: [...moves], floor, draw, x, y, ...(isSpotSeed(spotSeed) ? { spotSeed } : {}) };
}

function isName(value: unknown): value is string {
    return typeof value === 'string' && value.length > 0 && value.length <= 64;
}

function isWhole(value: unknown, min: number, max: number): value is number {
    return typeof value === 'number' && Number.isInteger(value) && value >= min && value <= max;
}
