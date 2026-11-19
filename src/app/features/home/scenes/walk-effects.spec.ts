import { describe, expect, it } from 'vitest';
import { WalkEffectLog } from './walk-effects';

describe('WalkEffectLog (the 3D frames\' one-shot effects)', () => {
    it('lists an effect from start to end, stamped on its clock, then lists nothing', () => {
        let now = 1000;
        const log = new WalkEffectLog(() => now);
        const id = log.start({ kind: 'ring', instanceId: 'bell-1', x: 40, y: 64 });
        now = 1200;
        expect(log.active()).toEqual([{ id, kind: 'ring', instanceId: 'bell-1', x: 40, y: 64, startedMs: 1000 }]);
        log.end(id);
        expect(log.active()).toEqual([]);
    });

    it('hands out rising ids across every log, so a view that changes source never replays one', () => {
        const first = new WalkEffectLog(() => 0);
        const second = new WalkEffectLog(() => 0);
        const a = first.start({ kind: 'water', x: 0, y: 0 });
        const b = second.start({ kind: 'water', x: 0, y: 0 });
        first.clear();
        const c = first.start({ kind: 'ring', x: 0, y: 0 });
        expect(b).toBeGreaterThan(a);
        expect(c).toBeGreaterThan(b);
    });

    it('omits an instance id it was not given', () => {
        const log = new WalkEffectLog(() => 0);
        log.start({ kind: 'water', x: 1, y: 2 });
        expect('instanceId' in log.active()[0]).toBe(false);
    });

    it('keeps one ring per bell: ringing again ends the old ring, other pieces and kinds play on', () => {
        const log = new WalkEffectLog(() => 0);
        const old = log.start({ kind: 'ring', instanceId: 'bell-1', x: 0, y: 0 });
        const other = log.start({ kind: 'ring', instanceId: 'bell-2', x: 0, y: 0 });
        const water = log.start({ kind: 'water', instanceId: 'bell-1', x: 0, y: 0 });
        log.endOn('ring', 'bell-1');
        const again = log.start({ kind: 'ring', instanceId: 'bell-1', x: 0, y: 0 });
        expect(log.active().map(effect => effect.id)).toEqual([other, water, again]);
        expect(log.active().some(effect => effect.id === old)).toBe(false);
    });

    it('returns the same empty list while nothing plays, and an end twice is nothing', () => {
        const log = new WalkEffectLog(() => 0);
        const empty = log.active();
        const id = log.start({ kind: 'water', x: 0, y: 0 });
        log.end(id);
        log.end(id);
        expect(log.active()).toBe(empty);
        log.start({ kind: 'water', x: 0, y: 0 });
        log.clear();
        expect(log.active()).toBe(empty);
    });

    it("carries an emote particle's sheet and lift, and adds neither to another kind", () => {
        const log = new WalkEffectLog(() => 5);
        const id = log.start({ kind: 'emote', x: 10, y: 20, sheet: 'Emote_Heart.None', lift: 36 });
        expect(log.active()).toEqual([{ id, kind: 'emote', x: 10, y: 20, startedMs: 5, sheet: 'Emote_Heart.None', lift: 36 }]);
        const ring = log.start({ kind: 'ring', instanceId: 'bell', x: 0, y: 0 });
        const listed = log.active().find(effect => effect.id === ring)!;
        expect('sheet' in listed || 'lift' in listed).toBe(false);
    });
});
