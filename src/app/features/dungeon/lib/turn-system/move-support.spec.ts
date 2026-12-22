import { describe, expect, it } from 'vitest';
import { pmdGenerations } from '../../../../shared/lib/pokemon-data';
import { filterImplementedMoves, isMoveImplemented, WITHHELD_MOVE_REASONS } from './move-support';

/** No-mislabel rule: only moves the engine actually performs get offered. */
describe('move support classifier', () => {
    it('allows plain damaging moves', () => {
        for (const m of ['Tackle', 'Ember', 'Thunderbolt', 'Karate Chop']) {
            expect(isMoveImplemented(m), m).toBe(true);
        }
    });

    it('allows special-damage formulas the calc engine computes', () => {
        for (const m of ['Seismic Toss', 'Dragon Rage', 'Low Kick', 'Grass Knot']) {
            expect(isMoveImplemented(m), m).toBe(true);
        }
    });

    it('allows drain and recoil moves (resolver applies both)', () => {
        for (const m of ['Absorb', 'Giga Drain', 'Take Down', 'Double-Edge']) {
            expect(isMoveImplemented(m), m).toBe(true);
        }
    });

    it('allows status moves whose effect the resolver applies', () => {
        for (const m of ['Growl', 'Swords Dance', 'Thunder Wave', 'Confuse Ray', 'Recover', 'Toxic', 'Hypnosis']) {
            expect(isMoveImplemented(m), m).toBe(true);
        }
    });

    it('offers the one-hit KOs and the turn-system effects now that the resolver performs them', () => {
        for (const m of [
            'Guillotine', 'Fissure', 'Horn Drill', 'Sheer Cold',
            'Counter', 'Mirror Coat', 'Metal Burst', 'Bide', 'Beat Up', 'Fling', 'Present',
        ]) {
            expect(isMoveImplemented(m), m).toBe(true);
        }
    });

    it('allows the weather-setting moves the engine flips floor weather for', () => {
        for (const m of ['Sunny Day', 'Rain Dance', 'Sandstorm', 'Hail', 'Snowscape']) {
            expect(isMoveImplemented(m), m).toBe(true);
        }
        // A dex weather move the engine does NOT map stays blocked
        expect(isMoveImplemented('Chilly Reception')).toBe(false);
    });

    it('allows the defensive states the engine now models (G4a)', () => {
        for (const m of [
            'Protect',
            'Detect',
            "King's Shield",
            'Spiky Shield',
            'Baneful Bunker',
            // The side guards, as doc 83 §3.14's team guards in the room.
            'Wide Guard',
            'Quick Guard',
            'Crafty Shield',
            'Mat Block',
            'Reflect',
            'Light Screen',
            'Safeguard',
            'Mist',
        ]) {
            expect(isMoveImplemented(m), m).toBe(true);
        }
    });

    it('allows the utility states the engine now models (G4b)', () => {
        // Four of these unhid themselves: `mapDexStatus` maps their dex
        // volatiles, so the generic status path applies them and this
        // classifier sees them without naming any of them. Curse and
        // Substitute are the two the dex can't describe, and are whitelisted
        // by name in move-support.ts.
        for (const m of ['Leech Seed', 'Taunt', 'Encore', 'Attract', 'Curse', 'Substitute']) {
            expect(isMoveImplemented(m), m).toBe(true);
        }
    });

    it('allows the four the dex could already describe (G4c)', () => {
        // Ingrain, Torment and Disable unhid themselves the way G4b's four
        // did — `mapDexStatus` maps their volatiles and nothing here names
        // them. Perish Song has no volatile (an `onHitField` we never run),
        // so it rides MOVE_INFLICTED_STATUSES like Smokescreen's Whiffer.
        for (const m of ['Ingrain', 'Torment', 'Disable', 'Perish Song']) {
            expect(isMoveImplemented(m), m).toBe(true);
        }
    });

    it('allows the exotic states the engine now models (G4d)', () => {
        // Three more that unhid themselves off `mapDexStatus`: Nightmare,
        // Foresight/Odor Sleuth and Magnet Rise all carried a volatile this
        // engine simply had no state to name. Rest is the odd one — it was
        // never blocked (its dex `heal` made it look implemented) and was
        // doing the WRONG thing, so `NAPPING_MOVE` is a name in
        // move-support.ts for the resolver's benefit, not for this
        // classifier's.
        for (const m of [
            'Nightmare',
            'Foresight',
            'Odor Sleuth',
            'Magnet Rise',
            'Rest',
        ]) {
            expect(isMoveImplemented(m), m).toBe(true);
        }
    });

    it('allows the self and team moves (dungeon moves 1/2)', () => {
        // The withheld moves whose target is the user or its team, each now
        // performed: a state off a mapped volatile (Endure, Focus Energy,
        // Laser Focus, Aqua Ring, Follow Me, Rage Powder), a status the dex
        // does not carry (Lock-On, Mind Reader, Lucky Chant, Wish), one of
        // the tables (boosts, cures, heals) or a name beside them.
        for (const m of [
            'Belly Drum', 'Endure', 'Focus Energy', 'Laser Focus', 'Aqua Ring',
            'Aromatherapy', 'Heal Bell', 'Refresh', 'Wish', 'Stockpile', 'Swallow',
            'Power Trick', 'Lock-On', 'Mind Reader', 'Lucky Chant', 'Tailwind',
            'Helping Hand', 'Acupressure', 'Healing Wish', 'Moonlight', 'Morning Sun',
            'Synthesis', 'Shore Up', 'Follow Me', 'Rage Powder', 'Grudge', 'Teleport',
            'Take Heart', 'Jungle Healing', 'Lunar Blessing', 'Heal Pulse',
            'Floral Healing', 'Aurora Veil', 'Gear Up', 'Magnetic Flux', 'Shed Tail',
            'Obstruct', 'Silk Trap', 'Burning Bulwark', 'Max Guard',
        ]) {
            expect(isMoveImplemented(m), m).toBe(true);
        }
    });

    it('withholds every status move it does not perform with a one-line reason (dungeon moves 2/2)', () => {
        // Every target this time, the foe-facing and floor-wide ones too.
        const unexplained: string[] = [];
        let withheld = 0;
        let status = 0;
        for (const move of pmdGenerations.get(9).moves) {
            if (move.category !== 'Status') continue;
            status++;
            if (isMoveImplemented(move.name)) continue;
            withheld++;
            if (!WITHHELD_MOVE_REASONS[move.name]) unexplained.push(move.name);
        }
        expect(unexplained).toEqual([]);
        // 219 of 268 performed, 49 withheld (the four side guards became
        // doc 83 §3.14's team guards; Soak, Magic Powder, Forest's Curse and
        // Trick-or-Treat became doc 98's type states).
        expect(status).toBe(268);
        expect(withheld).toBe(49);
        expect(Object.keys(WITHHELD_MOVE_REASONS)).toHaveLength(49);
    });

    it('withholds every other self or team move with a one-line reason', () => {
        // Showdown's user-and-team targets. A move here is either performed
        // or named in WITHHELD_MOVE_REASONS, so the gap is never silent.
        const TEAM_TARGETS = new Set([
            'self', 'allyTeam', 'allySide', 'adjacentAlly', 'allies', 'adjacentAllyOrSelf',
        ]);
        const unexplained: string[] = [];
        for (const move of pmdGenerations.get(9).moves) {
            if (move.category !== 'Status' || !TEAM_TARGETS.has(move.target)) continue;
            if (isMoveImplemented(move.name)) continue;
            if (!WITHHELD_MOVE_REASONS[move.name]) unexplained.push(move.name);
        }
        expect(unexplained).toEqual([]);
        for (const [name, reason] of Object.entries(WITHHELD_MOVE_REASONS)) {
            expect(isMoveImplemented(name), name).toBe(false);
            expect(reason.length, name).toBeGreaterThan(10);
        }
    });

    it('blocks status moves with unmodelled mechanics', () => {
        // What is STILL missing after G4d (doc 30 §1.1) and dungeon moves
        // 1/2 and 2/2: hazards, side guards, a hop with collision (Splash),
        // and the conditions left in the wiki's unmodelled list. Each has a
        // row in WITHHELD_MOVE_REASONS; a move with no mapped effect is
        // blocked, not silently offered.
        //
        // Magnet Rise used to head this list and is now on the one below:
        // its volatile is mapped, which is the whole of what "unhide a move"
        // means here. Transform is its replacement — a volatile-less move
        // for a state doc 30 still has no row for.
        for (const m of [
            'Stealth Rock',
            'Splash',
            'Transform',
        ]) {
            expect(isMoveImplemented(m), m).toBe(false);
        }
    });

    it('blocks unknown moves', () => {
        expect(isMoveImplemented('Totally Made Up Move')).toBe(false);
    });

    it('filterImplementedMoves preserves order and drops the rest', () => {
        expect(filterImplementedMoves(['Growl', 'Splash', 'Tackle', 'Fissure'])).toEqual([
            'Growl',
            'Tackle',
            'Fissure',
        ]);
    });
});
