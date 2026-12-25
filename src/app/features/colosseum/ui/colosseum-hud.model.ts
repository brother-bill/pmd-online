import type {
    ColosseumFighterSpec,
    ColosseumMatchup,
    ColosseumSide,
    KitAffix,
    KitAffixKind,
    KitPiece,
} from '../lib/colosseum-types';
import type { DailyAttempt, DailyResult } from '../lib/colosseum-daily';
import type { DailyStanding } from '../lib/colosseum-daily-board';
import type { RenownLook } from '../lib/colosseum-renown';
import type { RenownGain } from '../services/colosseum-renown.service';
import { wardrobeKey } from '../../../shared/config/accessories.config';
import { BALANCE } from '../../../shared/config/balance.config';
import { kitTotals, type KitTotals } from '../lib/colosseum-kit';
import { kitReinforcements } from '../lib/colosseum-kit-effects';
import { getPMDSpecies } from '../../../shared/lib/pokemon-data/pmd-species-adapter';
import { portraitOf, portraitSubjectKey, type PortraitSubject } from '../../../shared/lib/portraits/species-portrait';
import { cardDexName, cardTypes } from './army-picker/colosseum-army-picker.model';

/**
 * What the Colosseum overlay shows, derived (doc 64 v2): the scouting
 * rows, the kit's lines and the strength readout. Pure, so the copy the
 * player reads is tested.
 */

/** One row of the scouting report: a fighter, or the ones that look the same. */
export interface ScoutRow {
    /** Unique in its side: whose face it is. */
    key: string;
    species: string;
    /** How many fighters the row stands for; the panel says it only from 2 up. */
    count: number;
    /** "12" or "12–15". */
    levels: string;
    moves: string[];
    /** The types as the dex names them ("Water", "Flying"), a mega's forme's own. */
    types: string[];
    /** Its own face: the coat, the mega forme, and an own Pokémon's looks. */
    portrait: PortraitSubject;
    shiny: boolean;
    /** The mega forme's suffix ("Mega-X"). */
    mega?: string;
}

/**
 * A side as the scouting report lists it, most copies first: one row a
 * Pokémon, and copies share a row only when their faces are the same, so a
 * shiny is never hidden behind its plain double.
 */
export function scoutSide(fighters: readonly ColosseumFighterSpec[]): ScoutRow[] {
    const rows = new Map<string, { first: ColosseumFighterSpec; portrait: PortraitSubject; all: ColosseumFighterSpec[] }>();
    for (const f of fighters) {
        const portrait = portraitOf({ ...f.looks, species: cardDexName(f), shiny: f.shiny });
        const key = portraitSubjectKey(portrait);
        const row = rows.get(key);
        if (row) row.all.push(f);
        else rows.set(key, { first: f, portrait, all: [f] });
    }
    return [...rows]
        .map(([key, { first, portrait, all }]) => {
            const lo = Math.min(...all.map(f => f.level));
            const hi = Math.max(...all.map(f => f.level));
            return {
                key,
                species: first.species,
                count: all.length,
                levels: lo === hi ? `${lo}` : `${lo}–${hi}`,
                moves: [...new Set(all.flatMap(f => f.moves))],
                types: [...cardTypes(first)],
                portrait,
                shiny: !!first.shiny,
                ...(first.mega ? { mega: first.mega } : {}),
            };
        })
        .sort((a, b) => b.count - a.count || a.species.localeCompare(b.species));
}

/** A side's head count by species, biggest first: who a kit piece reaches, whatever coat they wear. */
function speciesGroups(fighters: readonly ColosseumFighterSpec[]): { species: string; count: number }[] {
    const counts = new Map<string, number>();
    for (const f of fighters) counts.set(f.species, (counts.get(f.species) ?? 0) + 1);
    return [...counts]
        .map(([species, count]) => ({ species, count }))
        .sort((a, b) => b.count - a.count || a.species.localeCompare(b.species));
}

export const AFFIX_ORDER: readonly KitAffixKind[] = [
    'atkPct',
    'spAtkPct',
    'defPct',
    'spDefPct',
    'hpPct',
    'regenPct',
    'swarmPct',
    'titanPct',
    'typePct',
];

/**
 * One kit line: the i18n keys `story.colosseum.affix.<key>` (what it adds)
 * and `story.colosseum.affixDetail.<key>` (when, and on whom), with their
 * params. Every number is read from the piece and from `BALANCE.colosseum`
 * (`swarmFrom`, `titanShare`), never written into the copy, so a retune the
 * same day changes the words with it (owner 2026-10-26: ".15% per ally past
 * three? .15% of what?").
 */
export interface KitLine {
    key: KitAffixKind;
    value: string;
    type?: string;
    /** `swarmPct`: the head count past which each fighter counts. */
    from?: number;
}

/**
 * The params every affix string takes, all read from the line and from
 * `BALANCE.colosseum`: `from` (swarm's head count) and `ratio` (titan's "at
 * least N× as many", the inverse of `titanShare`).
 */
export function kitLineParams(line: KitLine): Record<string, string | number> {
    return {
        value: line.value,
        type: line.type ?? '',
        from: line.from ?? BALANCE.colosseum.swarmFrom,
        ratio: pct(1 / BALANCE.colosseum.titanShare),
    };
}

export type ColosseumT = (key: string, params?: Record<string, string | number>) => string;

/** A string-only `instant` for the overlay's templates. */
export function colosseumT(trans: { instant(key: string, params?: object): unknown }): ColosseumT {
    return (key, params) => {
        const value = trans.instant(key, params);
        return typeof value === 'string' ? value : key;
    };
}

/**
 * What a side is called on every panel (doc 64 polish, finding 12): "Your
 * army" and "Opponent" in a run's bout, and by its color, Red or Blue, in an
 * exhibition, where neither side is the player's (`backed` is null). It is a
 * label, not a word for the middle of a sentence: a sentence that names a
 * side has its own key for each.
 */
export function sideName(t: ColosseumT, side: ColosseumSide, backed: ColosseumSide | null): string {
    if (backed === null) return t(`story.colosseum.side.${side}`);
    return t(side === backed ? 'story.colosseum.scout.army' : 'story.colosseum.scout.opponent');
}

// ─── The Daily Card's result (doc 64 §16.3) ────────────────────────────────

/** A day's bouts as letters: "W W L W W W". */
export function dailyLetters(t: ColosseumT, attempt: Pick<DailyAttempt, 'outcomes'>): string {
    if (attempt.outcomes.length === 0) return t('story.colosseum.daily.noBouts');
    return attempt.outcomes.map(o => t(`story.colosseum.daily.letter.${o}`)).join(' ');
}

/** The same in words, for the panel and as the letters' accessible name: "won, won, lost". */
export function dailyWords(t: ColosseumT, attempt: Pick<DailyAttempt, 'outcomes'>): string {
    if (attempt.outcomes.length === 0) return t('story.colosseum.daily.noBouts');
    return attempt.outcomes.map(o => t(`story.colosseum.daily.outcome.${o}`)).join(', ');
}

/** How the day's run ended, in a word or two. A called-off card is never recorded, so it has none. */
export function dailyEnd(t: ColosseumT, result: Pick<DailyResult, 'end'>): string {
    return t(`story.colosseum.daily.end.${result.end}`);
}

/** Where the day's result stands on the friends ranking, in words (§16.7.7). */
export const DAILY_STANDING_KEYS: Readonly<Record<DailyStanding, string>> = {
    counted: 'story.colosseum.daily.standing.counted',
    other: 'story.colosseum.daily.standing.other',
    late: 'story.colosseum.daily.standing.late',
    waiting: 'story.colosseum.daily.standing.waiting',
    guest: 'story.colosseum.daily.standing.guest',
    banned: 'story.colosseum.daily.standing.banned',
    frozen: 'story.colosseum.daily.standing.frozen',
};

/**
 * The line Copy result puts on the clipboard: `Daily Card 2026-12-22 · C661 ·
 * W W L W W W · Champion · 4,700 Poké`, in the player's language. The code
 * says which bank dealt the card: the same day and code is the same card.
 */
export function dailyShareLine(t: ColosseumT, result: DailyResult): string {
    return t('story.colosseum.daily.line', {
        day: result.dayKey,
        code: result.code,
        outcomes: dailyLetters(t, result),
        end: dailyEnd(t, result),
        amount: result.paid.toLocaleString('en-US'),
    });
}

/**
 * What a kit's reinforcements do in this bout, as a key and its params
 * (#7349: a Rescue Team on a five-strong army sent one fighter, on a full
 * one none, and nothing on screen said why). `short` when the side cap
 * stops some of them, for the warning color. Null when the kit has none.
 */
export function reinforceNote(
    kit: readonly KitPiece[],
    matchup: ColosseumMatchup,
    side: ColosseumSide,
): { key: string; params: Record<string, string | number>; short: boolean } | null {
    const r = kitReinforcements(matchup, side, kit);
    if (!r) return null;
    const params = { promised: r.promised, joining: r.joining, cap: r.cap, species: r.species ?? '' };
    if (r.joining <= 0) return { key: 'story.colosseum.kit.reinforceNone', params, short: true };
    if (r.joining < r.promised) return { key: 'story.colosseum.kit.reinforceSome', params, short: true };
    return { key: 'story.colosseum.kit.reinforceAll', params, short: false };
}

/** "0.36" — two decimals at most, never a float tail. */
export function pct(value: number): string {
    const rounded = Math.round(value * 100) / 100;
    return `${rounded}`;
}

function lineFor(kind: KitAffixKind, value: number, type?: string): KitLine {
    const line: KitLine = { key: kind, value: pct(value) };
    if (type) line.type = type;
    if (kind === 'swarmPct') line.from = BALANCE.colosseum.swarmFrom;
    return line;
}

export function affixLines(affixes: readonly KitAffix[]): KitLine[] {
    return [...affixes]
        .sort((a, b) => AFFIX_ORDER.indexOf(a.kind) - AFFIX_ORDER.indexOf(b.kind))
        .map(a => lineFor(a.kind, a.value, a.type));
}

/**
 * The kit as it is held, before any bout: every affix kind summed over the
 * pieces (one line per kind, and per type for a type affix). Swarm and titan
 * stay conditional here because they depend on the side the kit goes on;
 * `kitTotalLines` resolves them once that is known.
 */
export function kitSumLines(pieces: readonly KitPiece[]): KitLine[] {
    const sums = new Map<string, { kind: KitAffixKind; value: number; type?: string }>();
    for (const piece of pieces) {
        for (const affix of piece.affixes) {
            const key = affix.kind === 'typePct' ? `typePct:${affix.type ?? ''}` : affix.kind;
            const sum = sums.get(key) ?? { kind: affix.kind, value: 0, type: affix.type };
            sum.value += affix.value;
            sums.set(key, sum);
        }
    }
    return [...sums.values()]
        .sort(
            (a, b) =>
                AFFIX_ORDER.indexOf(a.kind) - AFFIX_ORDER.indexOf(b.kind) ||
                (a.type ?? '').localeCompare(b.type ?? ''),
        )
        .map(s => lineFor(s.kind, s.value, s.type));
}

/**
 * What a kit adds up to on the side it backs (§1.2 step 3: type and
 * head-count affixes depend on the side, so the totals are the real ones,
 * after the caps). Swarm and titan resolve into plain Attack / Sp. Atk and
 * max HP here, exactly as `kitTotals` hands them to the fighters.
 */
export function kitTotalLines(kit: readonly KitPiece[], matchup: ColosseumMatchup, side: ColosseumSide): KitLine[] {
    if (kit.length === 0) return [];
    const own = matchup[side].length;
    const other = matchup[side === 'red' ? 'blue' : 'red'].length;
    const totals: KitTotals = kitTotals(kit, own, other);
    const lines: KitLine[] = [];
    for (const key of ['atkPct', 'spAtkPct', 'defPct', 'spDefPct', 'hpPct', 'regenPct'] as const) {
        if (totals[key] > 0) lines.push(lineFor(key, totals[key]));
    }
    for (const [type, value] of Object.entries(totals.typePct)) {
        // A type no fighter on this side carries adds nothing, so it is not listed.
        if (value > 0 && sideHasType(matchup[side], type)) lines.push(lineFor('typePct', value, type));
    }
    return lines;
}

/**
 * Does a kit reach a per-side cap (`kitStatCapPct`, `kitRegenCapPct`)? Read
 * off either the held sums (`kitSumLines`: past the cap) or a side's
 * resolved totals (`kitTotalLines`: at it), so the panel can say the extra
 * is wasted.
 */
export function kitHitsCap(lines: readonly KitLine[]): boolean {
    const C = BALANCE.colosseum;
    return lines.some(line => {
        const value = Number(line.value);
        if (line.key === 'regenPct') return value >= C.kitRegenCapPct;
        return line.key !== 'swarmPct' && line.key !== 'titanPct' && value >= C.kitStatCapPct;
    });
}

// ─── Who a piece reaches ───────────────────────────────────────────────────

/** The types a species carries (the kit's type affix reads the same). */
export function speciesTypes(species: string): readonly string[] {
    return getPMDSpecies(species)?.types ?? ['Normal'];
}

function sideHasType(fighters: readonly ColosseumFighterSpec[], type: string): boolean {
    return fighters.some(f => speciesTypes(f.species).includes(type));
}

/**
 * Which fighters on `side` one affix lands on in this matchup, and whether
 * it applies at all (titan's head-count condition, a type nobody carries).
 * The kit panel's "applies to" column (owner 2026-10-26: "how do I even
 * view my list of spoils/upgrades that are being applied?").
 */
export interface AffixReach {
    applies: boolean;
    /** Species groups it reaches (empty when it does not apply). */
    groups: { species: string; count: number }[];
    /** Fighters reached in total. */
    count: number;
    /** `swarmPct`: what it resolves to on this side, per fighter. */
    resolved?: string;
}

export function affixReach(affix: KitAffix, matchup: ColosseumMatchup, side: ColosseumSide): AffixReach {
    const C = BALANCE.colosseum;
    const fighters = matchup[side];
    const other = matchup[side === 'red' ? 'blue' : 'red'];
    const groups = speciesGroups(fighters);
    const everyone = (): AffixReach => ({ applies: true, groups, count: fighters.length });
    const nobody = (): AffixReach => ({ applies: false, groups: [], count: 0 });
    switch (affix.kind) {
        case 'typePct': {
            const typed = groups.filter(g => affix.type && speciesTypes(g.species).includes(affix.type));
            const count = typed.reduce((n, g) => n + g.count, 0);
            return count > 0 ? { applies: true, groups: typed, count } : nobody();
        }
        case 'titanPct':
            return fighters.length <= other.length * C.titanShare ? everyone() : nobody();
        case 'swarmPct': {
            const past = Math.max(0, fighters.length - C.swarmFrom);
            if (past === 0) return nobody();
            return { ...everyone(), resolved: pct(Math.min(C.kitStatCapPct, past * affix.value)) };
        }
        default:
            return everyone();
    }
}

// ─── The strength readout (owner 2026-10-26: "hard to tell who's winning") ─

export interface SideStrength {
    standing: number;
    total: number;
    hp: number;
    maxHp: number;
}

/**
 * The tug-of-war: Red's share of the two sides' HP percentages, 0..1. Each
 * side's HP is taken as a share of its own max first, so the bar is even
 * at the bell whatever the head counts.
 */
export function tugShare(red: SideStrength, blue: SideStrength): number {
    const r = red.maxHp > 0 ? red.hp / red.maxHp : 0;
    const b = blue.maxHp > 0 ? blue.hp / blue.maxHp : 0;
    return r + b > 0 ? r / (r + b) : 0.5;
}

// ─── Renown (doc 64 §17.4) ────────────────────────────────────────────────

/** What each look is called. The two that are worn go by their wardrobe names. */
export const RENOWN_LOOK_KEYS: Readonly<Record<RenownLook, string>> = {
    flags: 'story.colosseum.renown.flags',
    medal: wardrobeKey('arena-medal'),
    fans: 'story.colosseum.renown.fans',
    laurel: wardrobeKey('champion-laurel'),
};

/** What a won bout did for the player's Renown, in words. */
export interface RenownGainWords {
    /** "+3 Renown". */
    gain: string;
    /** "New: Arena Medal", when the win opened a look. */
    opened: string | null;
}

export function renownGainWords(t: ColosseumT, { points, opened }: RenownGain): RenownGainWords {
    return {
        gain: t('story.colosseum.renown.gain', { points }),
        opened: opened && t('story.colosseum.renown.opened', { look: t(RENOWN_LOOK_KEYS[opened]) }),
    };
}
