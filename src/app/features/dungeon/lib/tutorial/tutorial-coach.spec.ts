import { describe, expect, it } from 'vitest';
import { TUTORIAL_TIPS, TUTORIAL_WAIT_OWN_TIP } from '../../../story/config/tutorial-lines';
import type { TutorialTipId } from '../../../story/config/tutorial-lines';
import { TutorialCoach, tipFocus, tutorialTipLine } from './tutorial-coach';
import type { TipFocus, TutorialSnapshot } from './tutorial-coach';

function snapshot(overrides: Partial<TutorialSnapshot> = {}): TutorialSnapshot {
    return {
        turn: 0, leaderLevel: 5, enemiesNear: 0, unfacedEnemyBeside: false, belly: 100, bellyMax: 100,
        hpRatio: 1, floor: 1, onStairsRoom: false, nearestEnemy: null, stairs: null, lastPickupAt: {}, ...overrides,
    };
}

function permutations<T>(values: readonly T[]): T[][] {
    if (!values.length) return [[]];
    return values.flatMap((value, index) =>
        permutations(values.filter((_, other) => other !== index)).map(rest => [value, ...rest]),
    );
}

describe('TutorialCoach', () => {
    it('queues simultaneous candidates in fixed priority and keeps every candidate across floors', () => {
        const coach = new TutorialCoach();
        coach.pickedUp('reviver_seed');
        coach.pickedUp('oran_berry');
        coach.pickedUp('apple_red');
        coach.observe(snapshot({ enemiesNear: 1, unfacedEnemyBeside: true }));
        coach.observe(snapshot({ enemiesNear: 0, leaderLevel: 6, onStairsRoom: true }));
        // The floor changes every turn from turn 1, which queues the wait lesson behind coop.
        const expected: TutorialTipId[] = ['turns', 'enemy-near', 'facing', 'levels', 'belly', 'oran', 'reviver', 'coop', 'wait', 'journal'];
        for (let turn = 0; turn < expected.length; turn++) {
            coach.observe(snapshot({ turn, leaderLevel: 6, floor: turn + 1 }));
            expect(coach.next()).toBe(expected[turn]);
            expect(coach.next()).toBeNull();
            coach.pickedUp('apple_red');
            coach.observe(snapshot({ turn, leaderLevel: 6, floor: turn + 1 }));
            expect(coach.next()).toBeNull();
        }
        expect(coach.firedTips()).toEqual(expected);
        coach.observe(snapshot({ turn: 9, enemiesNear: 2, unfacedEnemyBeside: true, leaderLevel: 7, onStairsRoom: true }));
        coach.pickedUp('oran_berry');
        coach.pickedUp('reviver_seed');
        expect(coach.next()).toBeNull();
    });

    it('waits for an observation, ignores unrelated pickups and does not spend empty turns', () => {
        const coach = new TutorialCoach();
        coach.pickedUp('money');
        expect(coach.next()).toBeNull();
        coach.observe(snapshot());
        expect(coach.next()).toBe('turns');
        // Starving at full HP: an empty belly is no lesson until an Apple is picked up.
        coach.observe(snapshot({ turn: 1, belly: 0 }));
        expect(coach.next()).toBeNull();
        coach.pickedUp('apple_red');
        expect(coach.next()).toBe('belly');
        expect(coach.next()).toBeNull();
    });

    it('detects a level increase from the initial observation rather than a hardcoded starter level', () => {
        const coach = new TutorialCoach();
        coach.observe(snapshot({ leaderLevel: 20 }));
        expect(coach.next()).toBe('turns');
        coach.observe(snapshot({ turn: 1, leaderLevel: 20 }));
        expect(coach.next()).toBeNull();
        coach.observe(snapshot({ turn: 2, leaderLevel: 21 }));
        expect(coach.next()).toBe('levels');
    });

    it('offers coop on the first turn after a fight clears, including a same-turn clear', () => {
        for (const clearTurn of [1, 2]) {
            const coach = new TutorialCoach();
            coach.observe(snapshot());
            coach.next();
            coach.observe(snapshot({ turn: 1, enemiesNear: 1 }));
            expect(coach.next()).toBe('enemy-near');
            coach.observe(snapshot({ turn: clearTurn }));
            if (clearTurn === 1) expect(coach.next()).toBeNull();
            coach.observe(snapshot({ turn: 2 }));
            expect(coach.next()).toBe('coop');
        }
    });

    it('fires every tip exactly once for every pickup, fight, level and stairs ordering, deterministically', () => {
        const events = ['apple_red', 'oran_berry', 'reviver_seed', 'fight', 'clear', 'level', 'stairs'] as const;
        for (const order of permutations(events)) {
            if (order.indexOf('fight') > order.indexOf('clear')) continue;
            const replay = (): readonly TutorialTipId[] => {
                const coach = new TutorialCoach();
                const state = snapshot();
                coach.observe(state);
                expect(coach.next()).toBe('turns');
                for (const event of order) {
                    state.turn++;
                    switch (event) {
                        case 'fight': state.enemiesNear = 2; state.unfacedEnemyBeside = true; break;
                        case 'clear': state.enemiesNear = 0; state.unfacedEnemyBeside = false; break;
                        case 'level': state.leaderLevel++; break;
                        case 'stairs': state.onStairsRoom = true; break;
                        default: coach.pickedUp(event); coach.pickedUp(event);
                    }
                    coach.observe(state);
                    coach.next();
                    expect(coach.next()).toBeNull();
                }
                for (let extra = 0; extra < 9; extra++) {
                    state.turn++;
                    // The next floor: the wait lesson's other way in, for a walk never hurt.
                    if (extra === 0) state.floor++;
                    coach.observe(state);
                    coach.next();
                    expect(coach.next()).toBeNull();
                }
                const fired = coach.firedTips();
                expect([...fired].sort()).toEqual(Object.keys(TUTORIAL_TIPS).sort());
                expect(new Set(fired).size).toBe(fired.length);
                for (const tip of fired) expect(tutorialTipLine(tip, 'keyboard').key).toMatch(/^story\.act1\.tutorial\.tips\./);
                return fired;
            };
            expect(replay()).toEqual(replay());
        }
    });

    it('teaches facing once, the first turn an enemy beside the leader is not the one it faces', () => {
        const coach = new TutorialCoach();
        coach.observe(snapshot());
        expect(coach.next()).toBe('turns');
        // Near but not beside, then beside and faced: neither is the moment.
        coach.observe(snapshot({ turn: 1, enemiesNear: 1 }));
        expect(coach.next()).toBe('enemy-near');
        coach.observe(snapshot({ turn: 2, enemiesNear: 1 }));
        expect(coach.next()).toBeNull();
        expect(coach.firedTips()).not.toContain('facing');
        coach.observe(snapshot({ turn: 3, enemiesNear: 1, unfacedEnemyBeside: true }));
        expect(coach.next()).toBe('facing');
        for (let turn = 4; turn < 8; turn++) {
            coach.observe(snapshot({ turn, enemiesNear: 1, unfacedEnemyBeside: true }));
            expect(coach.next()).toBeNull();
        }
        expect(coach.firedTips().filter(tip => tip === 'facing')).toHaveLength(1);
    });

    it('lets enemy-near speak first when the first enemy seen is already beside, and teaches facing next turn', () => {
        const coach = new TutorialCoach();
        coach.observe(snapshot());
        coach.next();
        coach.observe(snapshot({ turn: 1, enemiesNear: 1, unfacedEnemyBeside: true }));
        expect(coach.next()).toBe('enemy-near');
        // Queued at the trigger, so it still speaks once the enemy has moved round to the front.
        coach.observe(snapshot({ turn: 2, enemiesNear: 1 }));
        expect(coach.next()).toBe('facing');
    });

    it('names the turn-in-place binding of the device in the player\'s hands', () => {
        expect(tutorialTipLine('facing', 'keyboard')).toEqual({ key: TUTORIAL_TIPS.facing.keyboard, params: { button: 'Z' } });
        expect(tutorialTipLine('facing', 'gamepad')).toEqual({ key: TUTORIAL_TIPS.facing.gamepad, params: { button: 'Ⓨ' } });
        // The touch deck plays as a pad: its button is the pad's Y.
        expect(tutorialTipLine('facing', 'touch')).toEqual({ key: TUTORIAL_TIPS.facing.touch, params: { button: 'Ⓨ' } });
        expect(new Set(Object.values(TUTORIAL_TIPS.facing)).size).toBe(3);
        // Every other tip is one line on every device.
        for (const device of ['keyboard', 'gamepad', 'touch'] as const) {
            expect(tutorialTipLine('turns', device)).toEqual({ key: TUTORIAL_TIPS.turns, params: {} });
        }
    });

    it('prints that pad button the way the pad in hand does, and the touch deck its own Ⓨ', () => {
        expect(tutorialTipLine('facing', 'gamepad', 'xbox').params).toEqual({ button: 'Ⓨ' });
        expect(tutorialTipLine('facing', 'gamepad', 'playstation').params).toEqual({ button: '△' });
        // The top face button is X on a Nintendo pad.
        expect(tutorialTipLine('facing', 'gamepad', 'nintendo').params).toEqual({ button: 'Ⓧ' });
        expect(tutorialTipLine('facing', 'touch', 'playstation').params).toEqual({ button: 'Ⓨ' });
        expect(tutorialTipLine('facing', 'keyboard', 'nintendo').params).toEqual({ button: 'Z' });
    });

    it('teaches waiting a turn when the leader is hurt with nothing near, never mid-fight', () => {
        const coach = new TutorialCoach();
        coach.observe(snapshot());
        expect(coach.next()).toBe('turns');
        // Hurt with an enemy in range: resting is not the lesson yet.
        coach.observe(snapshot({ turn: 1, enemiesNear: 1, hpRatio: 0.5 }));
        expect(coach.next()).toBe('enemy-near');
        coach.observe(snapshot({ turn: 2, enemiesNear: 1, hpRatio: 0.4 }));
        expect(coach.next()).toBeNull();
        // The fight is over and the leader is still hurt: coop has the slot first, then wait.
        coach.observe(snapshot({ turn: 3, hpRatio: 0.4 }));
        expect(coach.next()).toBe('coop');
        coach.observe(snapshot({ turn: 4, hpRatio: 0.5 }));
        expect(coach.next()).toBe('wait');
        for (let turn = 5; turn < 9; turn++) {
            coach.observe(snapshot({ turn, hpRatio: 0.5, floor: turn }));
            expect(coach.next()).toBeNull();
        }
        expect(coach.firedTips().filter(tip => tip === 'wait')).toHaveLength(1);
    });

    it('teaches waiting on the next floor when the first was walked unhurt', () => {
        const coach = new TutorialCoach();
        coach.observe(snapshot());
        expect(coach.next()).toBe('turns');
        coach.observe(snapshot({ turn: 1 }));
        expect(coach.next()).toBeNull();
        coach.observe(snapshot({ turn: 2, floor: 2 }));
        expect(coach.next()).toBe('wait');
    });

    it('names the wait\'s two controls, Sprint and the attack, on the device in hand', () => {
        expect(tutorialTipLine('wait', 'keyboard')).toEqual({
            key: TUTORIAL_TIPS.wait.keyboard,
            params: { sprint: 'Shift', attack: 'Space' },
        });
        expect(tutorialTipLine('wait', 'gamepad')).toEqual({
            key: TUTORIAL_TIPS.wait.gamepad,
            params: { sprint: 'Ⓑ', attack: 'Ⓐ' },
        });
        expect(tutorialTipLine('wait', 'gamepad', 'playstation').params).toEqual({ sprint: '○', attack: '✕' });
        // The touch deck prints the Xbox letters it shows, whatever pad was last seen.
        expect(tutorialTipLine('wait', 'touch', 'playstation')).toEqual({
            key: TUTORIAL_TIPS.wait.touch,
            params: { sprint: 'Ⓑ', attack: 'Ⓐ' },
        });
        expect(new Set(Object.values(TUTORIAL_TIPS.wait)).size).toBe(3);
    });

    it('names Rest\'s own key or button once it has one; touch keeps the deck\'s chord (owner 2026-12-30)', () => {
        const own = { restKey: 'N', restButton: 10 };
        expect(tutorialTipLine('wait', 'keyboard', 'xbox', own)).toEqual({ key: TUTORIAL_WAIT_OWN_TIP, params: { rest: 'N' } });
        expect(tutorialTipLine('wait', 'gamepad', 'xbox', own)).toEqual({ key: TUTORIAL_WAIT_OWN_TIP, params: { rest: 'L3' } });
        expect(tutorialTipLine('wait', 'gamepad', 'xbox', { restKey: 'N' }).key).toBe(TUTORIAL_TIPS.wait.gamepad);
        expect(tutorialTipLine('wait', 'touch', 'xbox', own).key).toBe(TUTORIAL_TIPS.wait.touch);
    });

    it('names the player\'s own Sprint binding when it was remapped', () => {
        expect(tutorialTipLine('wait', 'keyboard', 'xbox', { key: 'Q', button: 7 }).params).toEqual({
            sprint: 'Q',
            attack: 'Space',
        });
        // Index 7 is the right trigger in the standard mapping.
        expect(tutorialTipLine('wait', 'gamepad', 'xbox', { key: 'Q', button: 7 }).params).toEqual({
            sprint: 'RT',
            attack: 'Ⓐ',
        });
    });

    it('returns a detached fired record and keeps runs independent', () => {
        const coach = new TutorialCoach();
        coach.observe(snapshot());
        coach.next();
        const record = coach.firedTips();
        coach.observe(snapshot({ turn: 1, onStairsRoom: true }));
        expect(coach.next()).toBe('journal');
        expect(record).toEqual(['turns']);
        const other = new TutorialCoach();
        other.observe(snapshot());
        expect(other.next()).toBe('turns');
    });
});

describe('tipFocus', () => {
    const seen = snapshot({
        nearestEnemy: { x: 7, y: 4 },
        stairs: { x: 12, y: 9 },
        lastPickupAt: { apple_red: { x: 2, y: 3 }, oran_berry: { x: 5, y: 6 }, reviver_seed: { x: 8, y: 1 } },
    });

    // Every tip id, by the record's own keys: a new tip fails the type until it is given a row here.
    const expected: Record<TutorialTipId, TipFocus> = {
        turns: { subject: 'leader', tile: null, glyph: null },
        'enemy-near': { subject: 'enemy', tile: { x: 7, y: 4 }, glyph: '!' },
        facing: { subject: 'enemy', tile: { x: 7, y: 4 }, glyph: '!' },
        levels: { subject: 'leader', tile: null, glyph: '♪' },
        belly: { subject: 'pickup', tile: { x: 2, y: 3 }, glyph: '…' },
        oran: { subject: 'pickup', tile: { x: 5, y: 6 }, glyph: null },
        reviver: { subject: 'pickup', tile: { x: 8, y: 1 }, glyph: null },
        coop: { subject: 'leader', tile: null, glyph: '♪' },
        wait: { subject: 'leader', tile: null, glyph: null },
        journal: { subject: 'stairs', tile: { x: 12, y: 9 }, glyph: '?' },
    };

    it.each(Object.entries(expected) as [TutorialTipId, TipFocus][])('points %s at its subject with its glyph', (tip, focus) => {
        expect(tipFocus(tip, seen)).toEqual(focus);
    });

    it('covers every tip the coach can fire', () => {
        expect(Object.keys(expected).sort()).toEqual(Object.keys(TUTORIAL_TIPS).sort());
    });

    it.each(Object.keys(expected) as TutorialTipId[])('falls back to the leader, keeping the glyph, when %s has no subject left', tip => {
        expect(tipFocus(tip, snapshot())).toEqual({ subject: 'leader', tile: null, glyph: expected[tip].glyph });
    });

    it('points a pickup tip at its own item, not at whichever item came last', () => {
        const onlyOran = snapshot({ lastPickupAt: { oran_berry: { x: 5, y: 6 } } });
        expect(tipFocus('oran', onlyOran).tile).toEqual({ x: 5, y: 6 });
        expect(tipFocus('belly', onlyOran)).toEqual({ subject: 'leader', tile: null, glyph: '…' });
    });

    it('returns a detached tile', () => {
        const tile = tipFocus('journal', seen).tile!;
        tile.x = 99;
        expect(seen.stairs).toEqual({ x: 12, y: 9 });
    });
});
