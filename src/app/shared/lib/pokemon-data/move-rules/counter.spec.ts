import { mechanicsOf, moveRuleInput } from '../pmd-move-mechanics';
import {
    BIDE_RELEASE_MULTIPLIER,
    COUNTER_EFFECTS,
    COUNTER_MOVE_IDS,
    REACTIVE_STATE_RULES,
    answersWithStrike,
    counterEffect,
    counterRule,
    isStoringMove,
    reflectedShare,
} from './counter';

describe('move rules: counter', () => {
    it('holds the reactive moves, the stored and summoned hits and the callers', () => {
        for (const name of ['Counter', 'Mirror Coat', 'Metal Burst', 'Shell Trap', 'Bide', 'Beat Up', 'Fling', 'Payback', 'Metronome']) {
            const input = moveRuleInput(name);
            expect(counterRule.matches(input, mechanicsOf(input)), name).toBe(true);
        }
        for (const name of ['Protect', 'Tackle']) {
            const input = moveRuleInput(name);
            expect(counterRule.matches(input, mechanicsOf(input)), name).toBe(false);
        }
    });

    it('keys its list and its effects by dex id', () => {
        for (const id of COUNTER_MOVE_IDS) expect(moveRuleInput(id).dex?.id, id).toBe(id);
        for (const id of Object.keys(COUNTER_EFFECTS)) {
            expect(moveRuleInput(id).dex?.id, id).toBe(id);
            expect(COUNTER_MOVE_IDS, id).toContain(id);
        }
    });

    it('finds an effect by display name or dex id', () => {
        expect(counterEffect('Mirror Coat')).toEqual({ kind: 'reactive', state: 'mirrorCoat' });
        expect(counterEffect('mirrorcoat')).toEqual({ kind: 'reactive', state: 'mirrorCoat' });
        expect(counterEffect('Tackle')).toBeNull();
        expect(counterEffect(undefined)).toBeNull();
        expect(counterEffect('constructor')).toBeNull();
    });
});

/** Explorers of Sky's rows (Bulbapedia, each move's Mystery Dungeon section). */
describe('the EoS numbers', () => {
    it('Counter and Payback lay the Counter status; Mirror Coat and Metal Burst their own', () => {
        expect(counterEffect('Counter')).toEqual({ kind: 'reactive', state: 'counter' });
        expect(counterEffect('Payback')).toEqual({ kind: 'reactive', state: 'counter' });
        expect(counterEffect('Metal Burst')).toEqual({ kind: 'reactive', state: 'metalBurst' });
    });

    it('Counter and Mirror Coat send the whole hit back for 7 to 12 turns, Metal Burst half for 8 to 11', () => {
        expect(REACTIVE_STATE_RULES.counter).toEqual({ reply: 'reflect', answers: 'Physical', reflectScalar: 1, turns: [7, 12] });
        expect(REACTIVE_STATE_RULES.mirrorCoat).toEqual({ reply: 'reflect', answers: 'Special', reflectScalar: 1, turns: [7, 12] });
        expect(REACTIVE_STATE_RULES.metalBurst).toEqual({ reply: 'reflect', answers: 'any', reflectScalar: 0.5, turns: [8, 11] });
    });

    it('Shell Trap, which no Mystery Dungeon game has, lays a trap that answers a physical hit with the move itself', () => {
        expect(counterEffect('Shell Trap')).toEqual({ kind: 'reactive', state: 'shellTrap' });
        expect(REACTIVE_STATE_RULES.shellTrap).toEqual({ reply: 'strike', answers: 'Physical', turns: [2, 2] });
        expect(answersWithStrike('Shell Trap')).toBe(true);
        expect(answersWithStrike('shelltrap')).toBe(true);
        for (const name of ['Counter', 'Mirror Coat', 'Metal Burst', 'Bide', 'Tackle', undefined]) {
            expect(answersWithStrike(name), name).toBe(false);
        }
    });

    it('Bide, Revenge and Avalanche are the Bide wait, released doubled', () => {
        expect(BIDE_RELEASE_MULTIPLIER).toBe(2);
        for (const name of ['Bide', 'Revenge', 'Avalanche']) {
            expect(isStoringMove(name), name).toBe(true);
            expect(counterEffect(name), name).toEqual({ kind: 'store', releaseMultiplier: 2 });
        }
        expect(isStoringMove('Counter')).toBe(false);
        expect(isStoringMove(undefined)).toBe(false);
    });

    it('Comeuppance, which EoS never had, keeps the main series 1.5x', () => {
        expect(counterEffect('Comeuppance')).toEqual({ kind: 'payback', scalar: 1.5 });
    });
});

describe('reflectedShare: what one use can send back, against the hit survived', () => {
    it.each([
        ['Counter', 1],
        ['Payback', 1],
        ['Mirror Coat', 1],
        ['Metal Burst', 0.5],
        ['Bide', 2],
        ['Revenge', 2],
        ['Comeuppance', 1.5],
    ])('%s: %s', (name, share) => {
        expect(reflectedShare(name)).toBe(share);
    });

    it('is null for a move with no counter effect, and for Shell Trap, whose answer is a calc strike', () => {
        expect(reflectedShare('Shell Trap')).toBeNull();
        expect(reflectedShare('Beat Up')).toBeNull();
        expect(reflectedShare('Assurance')).toBeNull();
    });
});
