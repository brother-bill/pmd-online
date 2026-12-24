import type { Move } from '@pkmn/data';
import { classifyMove, getPMDMove } from '../pmd-move-adapter';
import { getCanonMoveRange } from '../pmd-canon-ranges';
import { pmdGenerations } from '../pmd-generations';
import { moveRuleInput } from '../pmd-move-mechanics';
import { DASH_REACH, FLOOR_STATE_REACH, fieldReach, priorityReach, resolveRange, ruleReach } from './range';

/**
 * Doc 83's range rules, one block per rule (§4.2 priority to the dash, §4.3
 * field-wide to the room or the floor), each asserted on the classifier and
 * on what `getPMDMove` builds for a move EoS never had. The examples are real
 * dex moves, so a dex update that moves one shows up here.
 */

/** The dex entry `getPMDMove` adapts: gen 9, else the newest generation that has it (Corrosive Gas). */
function move(id: string): Move {
    for (let gen = 9; gen >= 3; gen--) {
        const found = pmdGenerations.get(gen).moves.get(id);
        if (found) return found;
    }
    throw new Error(`no dex move ${id}`);
}

/** A dex move with one field changed, for the shapes the dex has no example of. */
function variant(id: string, change: Partial<Move>): Move {
    return { ...move(id), ...change } as Move;
}

function reachOf(id: string) {
    const built = getPMDMove(move(id).name);
    return { range: built.range, target: built.target, cutsCorners: built.cutsCorners };
}

describe('range rules: each answers only for a move with no EoS row', () => {
    it.each(['jetpunch', 'thunderclap', 'accelerock', 'snowscape', 'teatime', 'stickyweb', 'auroraveil', 'corrosivegas', 'partingshot', 'lifedew'])(
        '%s has no canon row, so a rule decides it',
        id => {
            expect(getCanonMoveRange(id)).toBeUndefined();
            expect(ruleReach(move(id))).toBeDefined();
            expect(resolveRange(moveRuleInput(move(id).name)).source).toBe('rule');
        },
    );

    it('an EoS move keeps its canon row even where a rule would say otherwise', () => {
        // Quick Attack is +1 and Earthquake is aimed at everyone: both canon.
        expect(resolveRange(moveRuleInput('Quick Attack')).source).toBe('eos');
        expect(resolveRange(moveRuleInput('Earthquake')).source).toBe('eos');
        // Water Shuriken is a corner-cutting dash (its GtI row), not the rule's.
        expect(getPMDMove('Water Shuriken').cutsCorners).toBe(true);
    });
});

describe('§4.2: priority to the dash', () => {
    it.each([
        ['jetpunch', 'Physical', 1],
        ['accelerock', 'Physical', 1],
        ['firstimpression', 'Physical', 2],
        ['upperhand', 'Physical', 3],
        ['thunderclap', 'Special', 1],
    ] as const)('%s (%s, +%i) is the front-2 dash, no corners', (id, category, priority) => {
        const dexMove = move(id);
        expect(dexMove.category).toBe(category);
        expect(dexMove.priority).toBe(priority);
        expect(priorityReach(dexMove)).toEqual(DASH_REACH);
        expect(classifyMove(dexMove)).toEqual({ range: 'front-2', target: 'enemy', cutsCorners: false });
        expect(reachOf(id)).toEqual({ range: 'front-2', target: 'enemy', cutsCorners: false });
    });

    it('a special priority move dashes too: Thunderclap is no longer a ten-tile line', () => {
        // Without the rule, a 70-power special is the Flamethrower family.
        expect(classifyMove(variant('thunderclap', { priority: 0 })).range).toBe('front-10');
        expect(classifyMove(move('thunderclap')).range).toBe('front-2');
    });

    it('a status move with priority is not a dash', () => {
        // Spotlight (+3) and Baby-Doll Eyes (+1) stay the classifier's front tile.
        expect(priorityReach(move('spotlight'))).toBeUndefined();
        expect(classifyMove(move('spotlight')).range).toBe('front-1');
        expect(classifyMove(move('babydolleyes')).range).toBe('front-1');
        // Protect-likes (+4) stay on the user.
        expect(classifyMove(move('silktrap')).range).toBe('self');
    });

    it('a negative priority means nothing', () => {
        expect(priorityReach(move('dragontail'))).toBeUndefined();
        expect(classifyMove(move('dragontail')).range).toBe('front-1');
        // Shell Trap (-3) keeps its burst shape.
        expect(classifyMove(move('shelltrap')).range).toBe('around-1');
    });

    it('the dash comes before a damaging area shape', () => {
        // No dex damaging move is both: a +1 burst would still dash.
        const burst = variant('jetpunch', { target: 'allAdjacentFoes' });
        expect(classifyMove(burst)).toEqual({ range: 'front-2', target: 'enemy', cutsCorners: false });
    });
});

describe('§4.3: field-wide to the room or the floor', () => {
    it('a weather, terrain or room is one floor state, aimed at no body', () => {
        for (const id of ['snowscape', 'psychicterrain', 'chillyreception']) {
            expect(fieldReach(move(id)), id).toEqual(FLOOR_STATE_REACH);
            expect(reachOf(id), id).toEqual({ range: 'floor', target: 'all', cutsCorners: true });
        }
    });

    it('a status move aimed at everyone that acts on bodies reaches the room, not the floor', () => {
        // Teatime makes everyone eat a Berry; Court Change acts on both
        // sides' guards. Neither sets a floor state, so neither is `floor`.
        for (const id of ['teatime', 'courtchange']) {
            expect(classifyMove(move(id)), id).toEqual({ range: 'room', target: 'all', cutsCorners: true });
        }
    });

    it("a hazard is laid in the user's room", () => {
        expect(reachOf('stickyweb')).toEqual({ range: 'room', target: 'enemy', cutsCorners: true });
    });

    it("a team move reaches the user's teammates in the room", () => {
        for (const id of ['auroraveil', 'gearup', 'happyhour', 'lifedew']) {
            expect(reachOf(id), id).toEqual({ range: 'room', target: 'party', cutsCorners: true });
        }
    });

    it('a status move aimed at every foe nearby, or heard by them, reaches the foes in the room', () => {
        for (const id of ['corrosivegas', 'partingshot']) {
            expect(reachOf(id), id).toEqual({ range: 'room', target: 'enemy', cutsCorners: true });
        }
        // The rule says the same of Noble Roar and Confide; the owner's
        // choice (`CHOSEN_MOVE_RANGES`) comes before it.
        for (const id of ['nobleroar', 'confide']) {
            expect(classifyMove(move(id)), id).toEqual({ range: 'room', target: 'enemy', cutsCorners: true });
            expect(reachOf(id).range, id).toBe('front-1');
        }
    });

    it('a sound move on the user stays on the user', () => {
        expect(fieldReach(move('clangoroussoul'))).toBeUndefined();
        expect(classifyMove(move('clangoroussoul')).range).toBe('self');
    });

    it('a damaging move aimed at everyone reaches everyone in the room', () => {
        // The dex has no gen-5-onward damaging `all` move outside the canon
        // table, so Earthquake's shape stands in for one.
        const quake = variant('earthquake', { target: 'all', name: 'Quake Variant' as Move['name'], id: 'quakevariant' as Move['id'] });
        expect(fieldReach(quake)).toEqual({ range: 'room', target: 'all', cutsCorners: true });
        expect(classifyMove(quake).range).toBe('room');
    });

    it('a damaging burst is a shape, not a field move', () => {
        expect(fieldReach(move('torchsong'))).toBeUndefined();
        expect(classifyMove(move('torchsong')).range).toBe('around-1');
    });
});
