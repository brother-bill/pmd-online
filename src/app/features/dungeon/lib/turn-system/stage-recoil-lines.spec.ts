import type { BoostID } from '@pkmn/data';
import { describe, expect, it } from 'vitest';
import { BALANCE } from '../../../../shared/config/balance.config';
import { getMoveMechanics, moveDetails, pmdGenerations } from '../../../../shared/lib/pokemon-data';
import type { FloorConditionType } from './floor-condition-type';
import {
    ACUPRESSURE_MOVE,
    ACUPRESSURE_STAGES,
    ACUPRESSURE_STATS,
    AURORA_VEIL_MOVE,
    DEFOG_MOVE,
    FLOOR_CONDITION_MOVES,
    isMoveImplemented,
    MOVE_BOOSTS,
    NON_GHOST_CURSE_BOOSTS,
    POISONED_ONLY_BOOSTS,
    STRENGTH_SAP_MOVE,
    TRICK_ROOM_MOVE,
} from './move-support';

/**
 * Every stage, recoil, crash and turn count a move's line states is the one
 * combat pays (heal-lines.spec.ts's rule, for the other numbers a mainline
 * shortDesc carries). A move with no line of this game's falls back to the
 * @pkmn shortDesc (`moveDetails`), whose numbers are the main series':
 * Wave Crash's "Has 33% recoil" against the eighth of the user's MAX HP
 * `recoilRuleMaxHpShare` charges, Cotton Guard's "+3" against the two steps
 * doc 83 §4.9 caps a lone raise at, Electric Terrain's 5 turns against
 * `BALANCE.floorConditionTurns`' 10.
 *
 *  - Stages: each stat a line raises or lowers "by N" (or "+N Atk") moves
 *    that many steps. Speed is a travel level, moved one level per use
 *    whatever the number (`applyStageSteps`), so a line that moves speed
 *    says one. A stat the line names that combat never moves fails.
 *  - Recoil: a share stated next to "recoil" is the max-HP share combat
 *    charges (`resolveRecoil`), and the line says "max HP".
 *  - Crash: a share stated next to "miss" is the share of the missed
 *    strike's damage combat charges (`resolveCrash`), never of max HP.
 *  - Turns: "for N turns" (or "N to M turns") on a move this file maps to
 *    its engine clock is that clock's length.
 *
 * A line that states no number promises none and passes: EoS's own rows
 * say "some recoil damage" and "the user is hurt instead".
 */

const WORD_NUMBERS: Record<string, number> = {
    one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10,
    eleven: 11, twelve: 12, fifteen: 15, twenty: 20, thirty: 30,
};
const NUMBER = `(\\d+|${Object.keys(WORD_NUMBERS).join('|')})`;

function numberOf(token: string): number {
    return WORD_NUMBERS[token.toLowerCase()] ?? Number(token);
}

/** The stat names a line uses, longest first, each to its dex id ("all stats" to the five). */
const STAT_WORDS: readonly [RegExp, readonly BoostID[]][] = [
    [/^(Special Attack|SpAtk|SpA)$/, ['spa']],
    [/^(Special Defense|SpDef|SpD)$/, ['spd']],
    [/^(Attack|Atk)$/, ['atk']],
    [/^(Defense|Def)$/, ['def']],
    [/^(Speed|speed|Spe)$/, ['spe']],
    [/^accuracy$/i, ['accuracy']],
    [/^(evasion|evasiveness)$/i, ['evasion']],
    [/^all stats$/i, ['atk', 'def', 'spa', 'spd', 'spe']],
];
const STAT = 'Special Attack|Special Defense|SpAtk|SpDef|SpA|SpD|Attack|Atk|Defense|Def|Speed|speed|Spe|accuracy|evasiveness|evasion|all stats';

function statsOf(word: string): readonly BoostID[] {
    return STAT_WORDS.find(([pattern]) => pattern.test(word))?.[1] ?? [];
}

/**
 * The text split into sentences, with "Sp. Atk" and "Sp. Def" closed up
 * first so their full stop does not end one.
 */
function sentences(text: string): string[] {
    return text.replace(/Sp\. ?(Atk|Def)/g, 'Sp$1').split(/[.;!?]/);
}

/**
 * The stage changes a line states, as (stat, size) pairs. Inside one
 * sentence, "by N" sizes every stat named since the last size ("Lowers Def,
 * SpD by 1; raises Atk, SpA, Spe by 2"), and "+N Atk" / "-N Def" sizes the
 * stat it stands before.
 */
function stagesSaid(text: string): { stat: BoostID; size: number }[] {
    const out: { stat: BoostID; size: number }[] = [];
    const token = new RegExp(
        `([+\\-−])(\\d+)\\s*(${STAT})\\b|\\b(${STAT})\\b|\\bby ${NUMBER}\\b(?!\\s*(%|x|\\/|\\.\\d|HP|PP|power|kg))`,
        'g',
    );
    for (const sentence of sentences(text)) {
        let pending: BoostID[] = [];
        for (const match of sentence.matchAll(token)) {
            const [, , prefixed, prefixedStat, stat, by] = match;
            if (prefixedStat !== undefined) {
                for (const id of statsOf(prefixedStat)) out.push({ stat: id, size: Number(prefixed) });
            } else if (stat !== undefined) {
                pending.push(...statsOf(stat));
            } else if (by !== undefined) {
                for (const id of pending) out.push({ stat: id, size: numberOf(by) });
                pending = [];
            }
        }
    }
    return out;
}

type Steps = Readonly<Partial<Record<BoostID, number>>>;

/**
 * Every stage change combat can pay for the move, by stat, as the sizes a
 * line may state: the mechanics profile's stages (the status move's, the
 * user's cost, each secondary's, a knockout rise, a shield's punishment),
 * and the tables dungeon moves 1/2 and 2/2 branch on by name. Speed is one
 * level whatever the steps.
 */
function stagesPaid(name: string): Map<BoostID, Set<number>> {
    const mechanics = getMoveMechanics(name);
    const tables: (Steps | null | undefined)[] = [
        mechanics.boosts,
        mechanics.selfBoosts,
        ...mechanics.effects.flatMap(effect => [effect.boosts, effect.selfBoosts]),
        mechanics.stageRider?.kind === 'knockout-boost' ? mechanics.stageRider.selfBoosts : null,
        mechanics.guard?.punish?.boosts,
        MOVE_BOOSTS[name] as Steps | undefined,
        POISONED_ONLY_BOOSTS[name] as Steps | undefined,
        name === 'Curse' ? (NON_GHOST_CURSE_BOOSTS as Steps) : null,
        // The branches that write their stages inline (combat-resolver.ts).
        name === STRENGTH_SAP_MOVE ? { atk: -1 } : null,
        name === DEFOG_MOVE ? { evasion: -1 } : null,
        name === TRICK_ROOM_MOVE ? { spe: 1 } : null,
        name === ACUPRESSURE_MOVE ? Object.fromEntries(ACUPRESSURE_STATS.map(stat => [stat, ACUPRESSURE_STAGES])) : null,
    ];
    const paid = new Map<BoostID, Set<number>>();
    for (const table of tables) {
        for (const [stat, steps] of Object.entries(table ?? {}) as [BoostID, number][]) {
            if (!steps) continue;
            const size = stat === 'spe' ? 1 : Math.abs(steps);
            paid.set(stat, (paid.get(stat) ?? new Set()).add(size));
        }
    }
    return paid;
}

const SHARE = /three quarters|two thirds|a quarter|a third|an eighth|a sixteenth|\bhalf\b|(\d+)%|(\d+)\/(\d+)/g;
const WORD_SHARES: Record<string, number> = {
    'three quarters': 3 / 4,
    'two thirds': 2 / 3,
    'a quarter': 1 / 4,
    'a third': 1 / 3,
    'an eighth': 1 / 8,
    'a sixteenth': 1 / 16,
    half: 1 / 2,
};

/** The shares the sentences matching `about` state, and whether those sentences name max HP. */
function sharesSaid(text: string, about: RegExp): { shares: string[]; maxHp: boolean } {
    const said = sentences(text).filter(sentence => about.test(sentence));
    const shares = said.flatMap(sentence =>
        [...sentence.matchAll(SHARE)].map(([word, pct, num, den]) =>
            (pct !== undefined ? Number(pct) / 100 : num !== undefined ? Number(num) / Number(den) : WORD_SHARES[word]).toFixed(3),
        ),
    );
    return { shares, maxHp: said.some(sentence => /max(imum)? HP/i.test(sentence)) };
}

function share(fraction: readonly [number, number] | null): string | null {
    return fraction ? (fraction[0] / fraction[1]).toFixed(3) : null;
}

/** The turn counts a line states ("for ten turns", "three to five turns"), as [low, high]. */
function turnsSaid(text: string): [number, number][] {
    const turns = new RegExp(`\\b${NUMBER}(?:\\s*(?:to|-)\\s*${NUMBER})?\\s+turns\\b`, 'gi');
    return [...text.matchAll(turns)].map(([, low, high]) => [numberOf(low), numberOf(high ?? low)]);
}

const FLOOR_TURNS = BALANCE.floorConditionTurns as Readonly<Record<FloorConditionType, number | null>>;

/** The engine clock behind a move's turn count, [low, high], or null when this file maps none. */
function turnsPaid(name: string): [number, number] | null {
    const floor = FLOOR_CONDITION_MOVES[name];
    if (floor) {
        const turns = FLOOR_TURNS[floor];
        return turns === null ? null : [turns, turns];
    }
    const trap = getMoveMechanics(name).trap;
    if (trap) return [trap.turns[0], trap.turns[1]];
    if (name === AURORA_VEIL_MOVE) return [BALANCE.screenTurns, BALANCE.screenTurns];
    if (name === 'Psychic Noise') return [BALANCE.healBlockTurns.min, BALANCE.healBlockTurns.max];
    if (name === 'Throat Chop') return [BALANCE.throatChopTurns, BALANCE.throatChopTurns];
    if (name === 'Syrup Bomb') return [BALANCE.travelSpeedSlowTurns, BALANCE.travelSpeedSlowTurns];
    return null;
}

/**
 * Moves whose line states stages the engine does not pay yet, where the
 * gap is the ENGINE's (the move is offered, but its branch moves nothing),
 * each with why. Fixing the engine removes the row; the last test fails
 * when a gap is closed and its row is still here.
 */
const ENGINE_GAPS: Readonly<Record<string, string>> = {
    'Flower Shield': 'TYPE_GATED_BOOSTS gates a MOVE_BOOSTS row it does not have, so the Grass-type Defense raise never lands',
    Rototiller: 'TYPE_GATED_BOOSTS gates a MOVE_BOOSTS row it does not have, so the Attack and Sp. Atk raise never lands',
    'Clanging Scales': "the dex keeps its Defense drop in `selfBoost` (once per use), which the mechanics profile never reads",
    'Scale Shot': "the dex keeps its Defense drop and speed rise in `selfBoost` (after the last strike), which the mechanics profile never reads",
    'Electro Shot': "the charge turn's Sp. Atk raise is the dex's `onTryMove`, and the charge branch raises nothing",
    'Meteor Beam': "the charge turn's Sp. Atk raise is the dex's `onTryMove`, and the charge branch raises nothing",
};

/** Every move a player can be offered: implemented, and not a Max or Z-Move (no learnset has one). */
const OFFERED = [...pmdGenerations.get(9).moves]
    .filter(move => !move.isMax && !move.isZ && isMoveImplemented(move.name))
    .map(move => move.name);

function line(name: string): string {
    return moveDetails(name).description ?? '';
}

describe('move lines: the stages, recoil, crash and turns a line states are the ones combat pays', () => {
    it('reads the mainline shapes and this game\'s', () => {
        expect(stagesSaid("Lowers Def, SpD by 1; raises Atk, SpA, Spe by 2.")).toEqual([
            { stat: 'def', size: 1 }, { stat: 'spd', size: 1 },
            { stat: 'atk', size: 2 }, { stat: 'spa', size: 2 }, { stat: 'spe', size: 2 },
        ]);
        expect(stagesSaid('Target: 100% -1 Def. During Gravity: 1.5x power.')).toEqual([{ stat: 'def', size: 1 }]);
        expect(stagesSaid("Hits the target, but lowers the user's Defense and Special Defense by one stage.")).toEqual([
            { stat: 'def', size: 1 }, { stat: 'spd', size: 1 },
        ]);
        expect(stagesSaid('Raises Def, Sp. Def of allies with Plus/Minus by 1.')).toEqual([
            { stat: 'def', size: 1 }, { stat: 'spd', size: 1 },
        ]);
        expect(turnsSaid('Traps and damages the target for 4-5 turns.')).toEqual([[4, 5]]);
        expect(turnsSaid('It lasts three to five turns.')).toEqual([[3, 5]]);
    });

    it.each(OFFERED.filter(name => !(name in ENGINE_GAPS)))('%s', name => {
        const text = line(name);
        const paid = stagesPaid(name);
        for (const { stat, size } of stagesSaid(text)) {
            expect([...(paid.get(stat) ?? [])], `${name}: "${text}" moves ${stat} by ${size}`).toContain(size);
        }

        const recoil = sharesSaid(text, /recoil/i);
        if (recoil.shares.length > 0) {
            expect(recoil.shares, `${name}: "${text}"`).toEqual([share(getMoveMechanics(name).recoil)]);
            expect(recoil.maxHp, `${name}: recoil is a share of the user's max HP`).toBe(true);
        }

        const crash = sharesSaid(text, /\bmiss/i);
        if (crash.shares.length > 0 && getMoveMechanics(name).crash) {
            expect(crash.shares, `${name}: "${text}"`).toEqual([share(getMoveMechanics(name).crash)]);
            expect(crash.maxHp, `${name}: crash is a share of the missed strike's damage`).toBe(false);
        }

        const clock = turnsPaid(name);
        if (clock) {
            for (const turns of turnsSaid(text)) expect(turns, `${name}: "${text}"`).toEqual(clock);
        }
    });

    it('Wave Crash says the eighth of max HP it costs, not the mainline third of the damage', () => {
        expect(getMoveMechanics('Wave Crash').recoil).toEqual([1, 8]);
        expect(sharesSaid(line('Wave Crash'), /recoil/i)).toEqual({ shares: [(1 / 8).toFixed(3)], maxHp: true });
    });

    it('the engine gaps are still gaps (a fixed one takes its row out)', () => {
        for (const name of Object.keys(ENGINE_GAPS)) {
            expect(OFFERED, name).toContain(name);
            expect(stagesPaid(name).size, name).toBe(0);
        }
    });
});
