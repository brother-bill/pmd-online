import { describe, expect, it } from 'vitest';
import { filterImplementedMoves, isMoveImplemented } from './move-support';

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

    it('blocks OHKO moves', () => {
        for (const m of ['Guillotine', 'Fissure', 'Horn Drill', 'Sheer Cold']) {
            expect(isMoveImplemented(m), m).toBe(false);
        }
    });

    it('allows the weather-setting moves the engine flips floor weather for', () => {
        for (const m of ['Sunny Day', 'Rain Dance', 'Sandstorm', 'Hail', 'Snowscape']) {
            expect(isMoveImplemented(m), m).toBe(true);
        }
        // A dex weather move the engine does NOT map stays blocked
        expect(isMoveImplemented('Chilly Reception')).toBe(false);
    });

    it('blocks status moves with unmodelled mechanics', () => {
        for (const m of ['Protect', 'Stealth Rock', 'Heal Bell', 'Substitute', 'Splash', 'Teleport', 'Tailwind']) {
            expect(isMoveImplemented(m), m).toBe(false);
        }
    });

    it('blocks unknown moves', () => {
        expect(isMoveImplemented('Totally Made Up Move')).toBe(false);
    });

    it('filterImplementedMoves preserves order and drops the rest', () => {
        expect(filterImplementedMoves(['Growl', 'Protect', 'Tackle', 'Fissure'])).toEqual([
            'Growl',
            'Tackle',
        ]);
    });
});
