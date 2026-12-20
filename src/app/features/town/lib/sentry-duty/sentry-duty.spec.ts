import { BALANCE } from '../../../../shared/config/balance.config';
import { hasSprite, MISSING_SPRITE_DEX_NOS } from '../../../../shared/config/sprite-coverage';
import { getItemDef } from '../../../../shared/config/item-registry';
import { isLegalMove } from '../../../../shared/lib/minigames/minigame-def';
import { pmdGenerations } from '../../../../shared/lib/pokemon-data/pmd-generations';
import { gameplayRng, seedGameplayRng } from '../../../../shared/lib/util/rng';
import {
    SENTRY_DUTY_KEYS,
    SENTRY_DUTY_WEIGHT_KEYS,
    cluesFor,
    revealedClues,
    sentryDutyDef,
    sentryDutyMaxScore,
    sentryDutyPool,
    sentryDutyReward,
    sentryDutySeed,
    weightBand,
} from './sentry-duty';
import type { SentryDutyMove, SentryDutyState } from './sentry-duty';

const dex = pmdGenerations.get(9).species;

/** A met list a mid-game player could have: 40 species with sprites, plus a few without. */
const MET = [
    'Pikachu', 'Raichu', 'Pichu', 'Bulbasaur', 'Ivysaur', 'Charmander', 'Charmeleon', 'Squirtle',
    'Wartortle', 'Caterpie', 'Pidgey', 'Rattata', 'Geodude', 'Graveler', 'Onix', 'Machop',
    'Psyduck', 'Golduck', 'Magikarp', 'Gyarados', 'Eevee', 'Vaporeon', 'Jolteon', 'Flareon',
    'Snorlax', 'Chikorita', 'Cyndaquil', 'Totodile', 'Wooper', 'Phanpy', 'Treecko', 'Torchic',
    'Mudkip', 'Shroomish', 'Skitty', 'Aron', 'Wailord', 'Shinx', 'Riolu', 'Lucario',
    // Sprite-less on the CDN: never at the gate.
    'Sewaddle', 'Swadloon', 'Gothita', 'Morpeko',
];
const SEED = sentryDutySeed('2026-12-13', 'player-1');

function play(def = sentryDutyDef(MET), seed = SEED): SentryDutyState {
    return def.init(seed, 1);
}

describe('Sentry Duty', () => {
    it('is a one-seat game', () => {
        const def = sentryDutyDef(MET);
        expect(def.minSeats).toBe(1);
        expect(def.maxSeats).toBe(1);
    });

    it('deals the same ten visitors and choices from the same seed', () => {
        const a = play();
        const b = play(sentryDutyDef([...MET].reverse()));
        expect(a).toEqual(b);
        expect(a.visitors).toHaveLength(BALANCE.sentryDutyVisitors);
        for (const visitor of a.visitors) {
            expect(visitor.choices).toHaveLength(BALANCE.sentryDutyChoices);
            expect(new Set(visitor.choices).size).toBe(BALANCE.sentryDutyChoices);
            expect(visitor.choices).toContain(visitor.answer);
        }
        expect(new Set(a.visitors.map(v => v.answer)).size).toBe(BALANCE.sentryDutyVisitors);
    });

    it('deals a different round for another day or another player', () => {
        const today = play();
        expect(play(undefined, sentryDutySeed('2026-12-14', 'player-1'))).not.toEqual(today);
        expect(play(undefined, sentryDutySeed('2026-12-13', 'player-2'))).not.toEqual(today);
    });

    it('never touches the gameplay stream', () => {
        seedGameplayRng(7);
        const expected = gameplayRng();
        seedGameplayRng(7);
        play();
        expect(gameplayRng()).toBe(expected);
    });

    it('never puts a species without a sprite at the gate', () => {
        const missing = [...MISSING_SPRITE_DEX_NOS].map(num => dex.get(String(num))?.name ?? '').filter(Boolean);
        const pool = sentryDutyPool([...MET, ...missing]);
        for (const name of pool) expect(hasSprite(dex.get(name)!.num)).toBe(true);
        for (let seed = 0; seed < 25; seed++) {
            for (const visitor of play(sentryDutyDef([...MET, ...missing]), seed).visitors) {
                for (const name of visitor.choices) expect(hasSprite(dex.get(name)!.num)).toBe(true);
            }
        }
    });

    it('tops a short met list up to a full round', () => {
        const state = play(sentryDutyDef(['Pikachu', 'Sewaddle']));
        expect(state.visitors).toHaveLength(BALANCE.sentryDutyVisitors);
        expect(sentryDutyPool(['Pikachu'])).toContain('Pikachu');
    });

    it('prefers wrong choices of the same type', () => {
        let shared = 0;
        let total = 0;
        for (let seed = 0; seed < 20; seed++) {
            for (const visitor of play(undefined, seed).visitors) {
                const types: readonly string[] = dex.get(visitor.answer)!.types;
                for (const name of visitor.choices.filter(n => n !== visitor.answer)) {
                    total++;
                    if (dex.get(name)!.types.some(type => types.includes(type))) shared++;
                }
            }
        }
        // Water and Normal alone have enough members in MET to fill most rows.
        expect(shared / total).toBeGreaterThan(0.5);
        // Pikachu has Raichu, Pichu, Jolteon and Shinx to stand beside it.
        const def = sentryDutyDef(MET);
        for (let seed = 0; seed < 200; seed++) {
            const visitor = def.init(seed, 1).visitors.find(v => v.answer === 'Pikachu');
            if (!visitor) continue;
            for (const name of visitor.choices) expect(dex.get(name)!.types).toContain('Electric');
        }
    });

    it('gives clues vague to exact, with the silhouette on the first text clue', () => {
        // Charmander and Bulbasaur have footprint cards, and still open on
        // their type: the card shows beside the silhouette (owner 2026-12-20).
        const clues = cluesFor('Charmander', ['Charmander', 'Cyndaquil', 'Torchic', 'Pikachu']);
        expect(clues.map(c => c.key)).toEqual([
            SENTRY_DUTY_KEYS.typeOne,
            SENTRY_DUTY_WEIGHT_KEYS[weightBand(8.5)],
            SENTRY_DUTY_KEYS.area,
            SENTRY_DUTY_KEYS.evo,
        ]);
        expect(clues[0].params).toEqual({ type: 'Fire' });
        expect(clues[3].params).toEqual({ species: 'Charmeleon' });
        expect(clues.map(c => c.silhouette)).toEqual([true, false, false, false]);
        expect(cluesFor('Bulbasaur', [])[0]).toMatchObject({ key: SENTRY_DUTY_KEYS.typeTwo, params: { type: 'Grass', type2: 'Poison' } });
    });

    it('names a relative only when it is not one of the choices', () => {
        const withEvo = cluesFor('Pichu', ['Pichu', 'Raichu', 'Shinx', 'Jolteon']);
        expect(withEvo.at(-1)).toMatchObject({ key: SENTRY_DUTY_KEYS.evo, params: { species: 'Pikachu' } });
        const pikachu = cluesFor('Pikachu', ['Pikachu', 'Pichu', 'Raichu', 'Shinx']);
        expect(pikachu.some(c => c.key === SENTRY_DUTY_KEYS.prevo || c.key === SENTRY_DUTY_KEYS.evo)).toBe(false);
        expect(cluesFor('Pikachu', ['Pikachu', 'Raichu', 'Shinx', 'Eevee']).at(-1))
            .toMatchObject({ key: SENTRY_DUTY_KEYS.prevo, params: { species: 'Pichu' } });
    });

    it('sorts weights into five bands', () => {
        const bands = new Set([0.1, 10, 30, 80, 400].map(weightBand));
        expect(bands.size).toBe(SENTRY_DUTY_WEIGHT_KEYS.length);
        expect(weightBand(BALANCE.sentryDutyWeightBandsKg[0])).toBe(1);
    });

    it('scores 3, 2, 1 then 0, and a miss reveals the next clue and rules the choice out', () => {
        const def = sentryDutyDef(MET);
        let state = play(def);
        const expected = [3, 2, 1, 0];
        for (const misses of [0, 1, 2, 3]) {
            const visitor = state.visitors[state.current];
            const wrong = visitor.choices.filter(n => n !== visitor.answer).slice(0, misses);
            for (const [index, name] of wrong.entries()) {
                expect(revealedClues(state)).toHaveLength(Math.min(index + 1, visitor.clues.length));
                state = def.apply(state, 0, { species: name });
                expect(def.legal(state, 0)).not.toContainEqual({ species: name });
            }
            expect(def.legal(state, 0)).toHaveLength(BALANCE.sentryDutyChoices - misses);
            const before = state.score;
            state = def.apply(state, 0, { species: visitor.answer });
            expect(state.score - before).toBe(expected[misses]);
            expect(state.results.at(-1)).toEqual({ answer: visitor.answer, misses, points: expected[misses] });
        }
    });

    it('ends after ten visitors with the score, and a perfect round scores the maximum', () => {
        const def = sentryDutyDef(MET);
        let state = play(def);
        while (!def.terminal(state)) {
            state = def.apply(state, 0, { species: state.visitors[state.current].answer });
        }
        expect(state.score).toBe(sentryDutyMaxScore());
        expect(def.terminal(state)).toEqual({ winner: null, reasonKey: SENTRY_DUTY_KEYS.end, scores: [30] });
        expect(def.legal(state, 0)).toEqual([]);
        expect(def.view(state, { seat: 0 }).turnSeat).toBeNull();
    });

    it('makes legal() the only validator', () => {
        const def = sentryDutyDef(MET);
        const state = play(def);
        const visitor = state.visitors[0];
        expect(def.legal(state, 1)).toEqual([]);
        for (const name of visitor.choices) expect(isLegalMove(def, state, 0, { species: name })).toBe(true);
        const stranger = MET.find(n => !visitor.choices.includes(n))!;
        expect(isLegalMove(def, state, 0, { species: stranger })).toBe(false);
        const after = def.apply(state, 0, { species: visitor.choices.find(n => n !== visitor.answer)! });
        expect(isLegalMove(def, after, 0, { species: after.removed[0] })).toBe(false);
    });

    it('is pure: apply never mutates its input', () => {
        const def = sentryDutyDef(MET);
        const state = play(def);
        const frozen = JSON.stringify(state);
        def.apply(state, 0, def.legal(state, 0)[0]);
        def.view(state, { seat: 0 });
        expect(JSON.stringify(state)).toBe(frozen);
    });

    it('round-trips through JSON at every step', () => {
        const def = sentryDutyDef(MET);
        let state = play(def);
        expect(JSON.parse(JSON.stringify(state))).toEqual(state);
        while (!def.terminal(state)) {
            const move: SentryDutyMove = def.legal(state, 0)[0];
            state = JSON.parse(JSON.stringify(def.apply(state, 0, move))) as SentryDutyState;
            expect(JSON.parse(JSON.stringify(state))).toEqual(state);
        }
    });

    it('holds keys and params in state, never English sentences', () => {
        for (const visitor of play().visitors) {
            for (const clue of visitor.clues) {
                expect(clue.key).toMatch(/^story\.sentry_duty\./);
                for (const value of Object.values(clue.params)) expect(String(value)).not.toMatch(/\s/);
            }
        }
    });

    it('maps a tapped choice to a move, and a ruled-out one to nothing', () => {
        const def = sentryDutyDef(MET);
        const state = play(def);
        const view = def.view(state, { seat: 0 });
        expect(view.cells).toHaveLength(view.cols * view.rows);
        expect(def.pick!(state, 0, 0, null)).toEqual({ move: { species: state.visitors[0].choices[0] } });
        const wrongIndex = state.visitors[0].choices.findIndex(n => n !== state.visitors[0].answer);
        const after = def.apply(state, 0, { species: state.visitors[0].choices[wrongIndex] });
        expect(def.pick!(after, 0, wrongIndex, null)).toEqual({ select: null });
        expect(def.view(after, { seat: 0 }).cells[wrongIndex]).toMatchObject({ labelKey: SENTRY_DUTY_KEYS.ruledOut, selectable: false });
    });

    it('pays the band the score reaches, every item real', () => {
        expect(sentryDutyReward(0)).toEqual({ poke: 40, itemId: 'oran_berry', rankPoints: 0 });
        expect(sentryDutyReward(sentryDutyMaxScore()).poke).toBe(BALANCE.sentryDutyRewards.at(-1)!.poke);
        for (const band of BALANCE.sentryDutyRewards) expect(getItemDef(band.itemId)).toBeDefined();
    });
});
