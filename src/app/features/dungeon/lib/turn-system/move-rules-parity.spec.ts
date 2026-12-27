import { COUNTER_EFFECTS, COUNTER_MOVE_IDS } from '../../../../shared/lib/pokemon-data/move-rules/counter';
import { INFLICTED_CRINGE_MOVE_IDS } from '../../../../shared/lib/pokemon-data/move-rules/flinch';
import { PROTECTION_MOVE_IDS } from '../../../../shared/lib/pokemon-data/move-rules/protection';
import { HP_COST_MOVE_IDS } from '../../../../shared/lib/pokemon-data/move-rules/self-ko';
import { INFLICTED_IMMOBILIZE_MOVE_IDS } from '../../../../shared/lib/pokemon-data/move-rules/trapping';
import { getMoveMechanics, pmdGenerations } from '../../../../shared/lib/pokemon-data';
import {
    BEAT_UP_MOVE,
    BELLY_DRUM_MOVE,
    CURSE_MOVE,
    DECOY_MOVE,
    DEFENSIVE_STATUS_MOVES,
    FLING_MOVE,
    MOVE_CALLERS,
    MOVE_INFLICTED_STATUSES,
    SHED_TAIL_MOVE,
} from './move-support';

/**
 * The move rules' id lists against the turn system's by-name tables
 * (doc 83 §3). The rule files live in `shared/` and cannot read
 * `move-support.ts`, so the categories they classify by id are held to the
 * tables the resolver still dispatches on: a move added to one and not the
 * other fails here. Once a category's dispatch moves into its rule file
 * (doc 83 §7), its table is gone and its row here goes with it.
 */

/** The dex id of a display name, failing on a name the dex does not know. */
function idOf(name: string): string {
    const move = pmdGenerations.get(9).moves.get(name);
    expect(move, `${name} is a dex move`).toBeDefined();
    return move?.id ?? name;
}

const REACTIVE_STATES = new Set(['counter', 'mirrorCoat', 'metalBurst', 'shellTrap', 'vitalThrow', 'enraged']);

describe('move rules: id lists match the turn system tables', () => {
    it("protection holds every protecting state's move, the Decoy and Shed Tail", () => {
        const protecting = Object.entries(DEFENSIVE_STATUS_MOVES)
            .filter(([, state]) => !REACTIVE_STATES.has(state))
            .map(([name]) => name);
        const expected = [...protecting, DECOY_MOVE, SHED_TAIL_MOVE].map(idOf).sort();
        expect([...PROTECTION_MOVE_IDS].sort()).toEqual(expected);
    });

    it('counter holds the reactive states, the counter effects, the resolver moves and the callers', () => {
        const reactive = Object.entries(DEFENSIVE_STATUS_MOVES)
            .filter(([, state]) => REACTIVE_STATES.has(state))
            .map(([name, state]) => [idOf(name), state] as const);
        // The reactive rows ARE the counter rule's: Counter, Payback, Pursuit,
        // Mirror Coat, Metal Burst, Shell Trap, Vital Throw, and Rage's state.
        const fromRule = Object.entries(COUNTER_EFFECTS)
            .flatMap(([id, effect]) => ('state' in effect ? [[id, effect.state] as const] : []));
        expect(Object.fromEntries(reactive)).toEqual(Object.fromEntries(fromRule));

        const dispatched = [BEAT_UP_MOVE, FLING_MOVE, ...Object.keys(MOVE_CALLERS)].map(idOf);
        for (const id of [...dispatched, ...Object.keys(COUNTER_EFFECTS)]) expect(COUNTER_MOVE_IDS).toContain(id);
        // The rest is Assurance, whose power is a damage rule (`'target-half-hp'`).
        const rest = COUNTER_MOVE_IDS.filter(id => !dispatched.includes(id) && !Object.hasOwn(COUNTER_EFFECTS, id));
        expect(rest).toEqual(['assurance']);
        expect(getMoveMechanics('assurance').damageRule).toBe('target-half-hp');
    });

    it('flinch and trapping hold the status moves that cringe or immobilize outright', () => {
        const laying = (status: string) =>
            Object.entries(MOVE_INFLICTED_STATUSES)
                .filter(([, laid]) => laid === status)
                .map(([name]) => idOf(name))
                .sort();
        expect([...INFLICTED_CRINGE_MOVE_IDS].sort()).toEqual(laying('cringe'));
        expect([...INFLICTED_IMMOBILIZE_MOVE_IDS].sort()).toEqual(laying('immobilized'));
    });

    it("self-ko's HP costs include the resolver's by-name ones", () => {
        for (const name of [BELLY_DRUM_MOVE, CURSE_MOVE, DECOY_MOVE, SHED_TAIL_MOVE]) {
            expect(HP_COST_MOVE_IDS).toContain(idOf(name));
        }
    });

    it('every id in every list is a dex move the profile classifies', () => {
        const lists = {
            protection: PROTECTION_MOVE_IDS,
            counter: COUNTER_MOVE_IDS,
            flinch: INFLICTED_CRINGE_MOVE_IDS,
            trapping: INFLICTED_IMMOBILIZE_MOVE_IDS,
            'self-ko': HP_COST_MOVE_IDS,
        } as const;
        for (const [category, ids] of Object.entries(lists)) {
            for (const id of ids) {
                const mechanics = getMoveMechanics(id);
                expect(mechanics.known, `${id} is a dex move`).toBe(true);
                expect(mechanics.categories, id).toContain(category);
            }
        }
    });
});
