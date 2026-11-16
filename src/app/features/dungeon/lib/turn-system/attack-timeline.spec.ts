import { describe, expect, it } from 'vitest';
import { BALANCE } from '../../../../shared/config/balance.config';
import { AttackTimeline, aoeHitStaggerMs, strikeImpactMs, type StrikeCues, type TimelineClock } from './attack-timeline';
import { impactDelayMs } from './combat-resolver';
import type { MoveVfxHit } from './combat-vfx';

/**
 * Doc 51 §2 (ticket 7): an observer runs a teammate's strike on the
 * attacker's own timeline, from the moment the observer starts the swing.
 * These pin the ORDER and the OFFSETS of every beat — swing, hit (particles
 * and sound), the damage number, the faint, idle — against a fake clock.
 */

/** A clock whose timers only fire when the spec advances it. */
class FakeClock implements TimelineClock {
    private time = 0;
    private timers: { at: number; seq: number; run: () => void }[] = [];
    private seq = 0;

    now(): number {
        return this.time;
    }

    after(delayMs: number, run: () => void): void {
        this.timers.push({ at: this.time + delayMs, seq: this.seq++, run });
    }

    advanceTo(time: number): void {
        for (;;) {
            this.timers.sort((a, b) => a.at - b.at || a.seq - b.seq);
            const next = this.timers[0];
            if (!next || next.at > time) break;
            this.timers.shift();
            this.time = next.at;
            next.run();
        }
        this.time = time;
    }
}

const MAX_LAG_MS = 2000;

function setup() {
    const clock = new FakeClock();
    const timeline = new AttackTimeline(clock, MAX_LAG_MS);
    const beats: string[] = [];
    const log = (beat: string) => beats.push(`${clock.now()} ${beat}`);
    const cues = (label: string): StrikeCues => ({
        swing: () => log(`${label} swing`),
        hit: () => log(`${label} hit`),
        idle: () => log(`${label} idle`),
    });
    /** Draw an outcome of `attacker`'s strike the way the scene does. */
    const outcome = (label: string, attacker?: string, at?: { x: number; y: number }) => {
        const delay = timeline.outcomeDelayMs(attacker, at);
        if (delay > 0) clock.after(delay, () => log(label));
        else log(label);
    };
    return { clock, timeline, beats, cues, outcome };
}

const melee: MoveVfxHit[] = [
    { particleKey: 'Tackle', animationType: 'melee', attacker: { x: 1, y: 1 }, target: { x: 2, y: 1 } },
];
const shot: MoveVfxHit[] = [
    { particleKey: 'Ember', animationType: 'projectile', attacker: { x: 1, y: 1 }, target: { x: 4, y: 1 } },
];

describe('AttackTimeline — one attack timeline on every screen (doc 51 §2)', () => {
    it('a single hit: swing at 0, hit at hitDelayMs, the damage with the hit, idle at animMs', () => {
        const { clock, timeline, beats, cues, outcome } = setup();
        timeline.strike('A', { hitDelayMs: 300, animMs: 700 }, cues('A'), { vfx: melee });
        // The damage follows the strike on the wire (ticket 6), a moment later
        clock.advanceTo(20);
        outcome('A damage', 'A', { x: 2, y: 1 });
        clock.advanceTo(2000);
        expect(beats).toEqual(['0 A swing', '300 A hit', '300 A damage', '700 A idle']);
    });

    it('a projectile: the damage waits out the flight to its target after the hit', () => {
        const { clock, timeline, beats, cues, outcome } = setup();
        const flight = impactDelayMs('projectile', { x: 1, y: 1 }, { x: 4, y: 1 });
        expect(flight).toBeGreaterThan(0);
        timeline.strike('A', { hitDelayMs: 250, animMs: 600 }, cues('A'), { vfx: shot });
        outcome('A damage', 'A', { x: 4, y: 1 });
        clock.advanceTo(2000);
        expect(beats).toEqual(['0 A swing', '250 A hit', `${250 + flight} A damage`, '600 A idle']);
    });

    it('a miss: particles and the miss sound at the hit, and nothing else to hold', () => {
        const { clock, timeline, beats, cues } = setup();
        timeline.strike('A', { hitDelayMs: 300, animMs: 700 }, cues('A'), { vfx: melee });
        expect(timeline.outcomeDelayMs('A')).toBe(300);
        clock.advanceTo(2000);
        expect(beats).toEqual(['0 A swing', '300 A hit', '700 A idle']);
        // Past its end the attacker has nothing in progress
        expect(timeline.outcomeDelayMs('A')).toBe(0);
    });

    it('hitInMs: the hit frame alone, before any flight, and zero once it has passed', () => {
        const { clock, timeline, cues } = setup();
        expect(timeline.hitInMs('A')).toBe(0);
        timeline.strike('A', { hitDelayMs: 250, animMs: 600 }, cues('A'), { vfx: shot });
        clock.advanceTo(50);
        expect(timeline.hitInMs('A')).toBe(200);
        expect(timeline.outcomeDelayMs('A', { x: 4, y: 1 })).toBe(200 + impactDelayMs('projectile', { x: 1, y: 1 }, { x: 4, y: 1 }));
        clock.advanceTo(300);
        expect(timeline.hitInMs('A')).toBe(0);
        expect(timeline.hitInMs(undefined)).toBe(0);
    });

    it('a KO: the number, then the faint, both at the hit — not on arrival', () => {
        const { clock, timeline, beats, cues, outcome } = setup();
        timeline.strike('A', { hitDelayMs: 300, animMs: 700 }, cues('A'), { vfx: melee });
        clock.advanceTo(15);
        outcome('A damage', 'A', { x: 2, y: 1 });
        outcome('A faint', 'A', { x: 2, y: 1 });
        clock.advanceTo(2000);
        expect(beats).toEqual([
            '0 A swing',
            '300 A hit',
            '300 A damage',
            '300 A faint',
            '700 A idle',
        ]);
    });

    it('a multi-hit: strikes play back to back, each outcome at its own strike’s hit', () => {
        const { clock, timeline, beats, cues, outcome } = setup();
        const timing = { hitDelayMs: 200, animMs: 500 };
        timeline.strike('A', timing, cues('A1'), { vfx: melee });
        outcome('A1 damage', 'A', { x: 2, y: 1 });
        // The second strike reaches us early — network jitter, 350ms into
        // the first swing — and its damage right behind it
        clock.advanceTo(350);
        timeline.strike('A', timing, cues('A2'), { vfx: melee });
        outcome('A2 damage', 'A', { x: 2, y: 1 });
        clock.advanceTo(3000);
        expect(beats).toEqual([
            '0 A1 swing',
            '200 A1 hit',
            '200 A1 damage',
            // No idle between: the next swing starts where this one ends
            '500 A2 swing',
            '700 A2 hit',
            '700 A2 damage',
            '1000 A2 idle',
        ]);
    });

    it('an outcome arriving after its hit draws on arrival', () => {
        const { clock, timeline, beats, cues, outcome } = setup();
        timeline.strike('A', { hitDelayMs: 300, animMs: 700 }, cues('A'), { vfx: melee });
        clock.advanceTo(450);
        outcome('A damage', 'A', { x: 2, y: 1 });
        clock.advanceTo(2000);
        expect(beats).toEqual(['0 A swing', '300 A hit', '450 A damage', '700 A idle']);
    });

    it('an outcome arriving before any strike of its attacker draws on arrival', () => {
        const { clock, timeline, beats, cues, outcome } = setup();
        // Nothing in progress for A: a tick, or a strike we never saw
        outcome('A damage', 'A', { x: 2, y: 1 });
        timeline.strike('A', { hitDelayMs: 300, animMs: 700 }, cues('A'), { vfx: melee });
        clock.advanceTo(2000);
        expect(beats).toEqual(['0 A damage', '0 A swing', '300 A hit', '700 A idle']);
    });

    it('an outcome with no attacker (round-end HP diff) is never held', () => {
        const { clock, timeline, beats, cues, outcome } = setup();
        timeline.strike('A', { hitDelayMs: 300, animMs: 700 }, cues('A'), { vfx: melee });
        outcome('diff', undefined, { x: 2, y: 1 });
        clock.advanceTo(2000);
        expect(beats[0]).toBe('0 A swing');
        expect(beats[1]).toBe('0 diff');
    });

    it("holds one attacker's outcome to their own swing, not another's", () => {
        const { clock, timeline, beats, cues, outcome } = setup();
        timeline.strike('A', { hitDelayMs: 300, animMs: 700 }, cues('A'), { vfx: melee });
        clock.advanceTo(100);
        timeline.strike('B', { hitDelayMs: 500, animMs: 900 }, cues('B'), { vfx: melee });
        outcome('A damage', 'A', { x: 2, y: 1 });
        outcome('B damage', 'B', { x: 2, y: 1 });
        clock.advanceTo(3000);
        expect(beats).toEqual([
            '0 A swing',
            '100 B swing',
            '300 A hit',
            '300 A damage',
            '600 B hit',
            '600 B damage',
            '700 A idle',
            '1000 B idle',
        ]);
    });

    it('a ghost mid-glide swings when the glide lands, and the whole strike shifts with it', () => {
        const { clock, timeline, beats, cues, outcome } = setup();
        timeline.strike('A', { hitDelayMs: 300, animMs: 700 }, cues('A'), { vfx: melee, startDelayMs: 120 });
        outcome('A damage', 'A', { x: 2, y: 1 });
        clock.advanceTo(2000);
        expect(beats).toEqual(['120 A swing', '420 A hit', '420 A damage', '820 A idle']);
    });

    it('a zero hit delay runs the swing and the hit at once', () => {
        const { timeline, beats, cues } = setup();
        timeline.strike('A', { hitDelayMs: 0, animMs: 400 }, cues('A'));
        expect(beats).toEqual(['0 A swing', '0 A hit']);
    });

    it('never lets a burst run the queue further behind than the lag bound, and idles once at the end', () => {
        const { clock, timeline, beats, cues } = setup();
        const timing = { hitDelayMs: 200, animMs: 900 };
        // A tab that slept through a multi-hit wakes to four strikes at once
        for (const label of ['A1', 'A2', 'A3', 'A4']) timeline.strike('A', timing, cues(label));
        clock.advanceTo(10_000);
        const swings = beats.filter(beat => beat.endsWith('swing'));
        // A1 now, A2 and A3 back to back; A4 would start 2700ms out, so it
        // starts at the 2000ms bound, over the tail of A3
        expect(swings).toEqual(['0 A1 swing', '900 A2 swing', '1800 A3 swing', '2000 A4 swing']);
        // One idle, when the last swing ends — never while one still plays
        expect(beats.filter(beat => beat.endsWith('idle'))).toEqual(['2900 A4 idle']);
    });

    it('idles after every swing that ends with nothing queued behind it', () => {
        const { clock, timeline, beats, cues } = setup();
        const timing = { hitDelayMs: 100, animMs: 400 };
        timeline.strike('A', timing, cues('A1'));
        clock.advanceTo(1000);
        timeline.strike('A', timing, cues('A2'));
        clock.advanceTo(3000);
        expect(beats.filter(beat => beat.endsWith('idle'))).toEqual(['400 A1 idle', '1400 A2 idle']);
    });
});

describe('strikeImpactMs', () => {
    it("takes the named target's flight, or the slowest hit's for an unnamed tile", () => {
        const near: MoveVfxHit = { animationType: 'projectile', attacker: { x: 1, y: 1 }, target: { x: 2, y: 1 } };
        const far: MoveVfxHit = { animationType: 'projectile', attacker: { x: 1, y: 1 }, target: { x: 5, y: 1 } };
        const nearMs = impactDelayMs('projectile', near.attacker, near.target);
        const farMs = impactDelayMs('projectile', far.attacker, far.target);
        expect(nearMs).toBeLessThan(farMs);
        expect(strikeImpactMs([near, far], { x: 2, y: 1 })).toBe(nearMs);
        expect(strikeImpactMs([near, far], { x: 9, y: 9 })).toBe(farMs);
        expect(strikeImpactMs([near, far])).toBe(farMs);
        expect(strikeImpactMs(melee, { x: 2, y: 1 })).toBe(0);
        expect(strikeImpactMs([])).toBe(0);
    });
});

describe('aoeHitStaggerMs: an area move shows its hits in order (doc 07 §3.5)', () => {
    it('is a short beat, well under 150ms', () => {
        expect(BALANCE.aoeHitStaggerMs).toBeGreaterThan(0);
        expect(BALANCE.aoeHitStaggerMs).toBeLessThan(150);
    });

    it('puts the first hit at 0 and each later one a beat after the last', () => {
        expect([0, 1, 2, 3].map(i => aoeHitStaggerMs(i))).toEqual([0, 1, 2, 3].map(i => i * BALANCE.aoeHitStaggerMs));
    });

    it('scales with the playback speed and refuses nonsense', () => {
        expect(aoeHitStaggerMs(2, 0.5)).toBe(BALANCE.aoeHitStaggerMs);
        expect(aoeHitStaggerMs(-1)).toBe(0);
        expect(aoeHitStaggerMs(Number.NaN)).toBe(0);
        expect(aoeHitStaggerMs(3, 0)).toBe(0);
        expect(aoeHitStaggerMs(3, Number.NaN)).toBe(0);
    });
});
