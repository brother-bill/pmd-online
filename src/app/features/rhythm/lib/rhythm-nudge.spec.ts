import { LibGamepadButton } from '@singularity/ngx-ui';
import { describe, expect, it } from 'vitest';

import { parseRhythmMessage } from '../../../shared/lib/multiplayer/parse';
import { RHYTHM_VERSION } from '../../../shared/lib/multiplayer/rhythm-protocol';
import { NO_NUDGES_HELD, nudgeEdges, nudgeForKey, nudgeStateFromPad } from './rhythm-input';
import { RhythmNudgeInbox, RhythmNudgeOutbox } from './rhythm-nudge';

const CFG = {
    shakeCooldownMs: 4_000,
    anyCooldownMs: 1_200,
    cheerCooldownMs: 3_000,
    inboundPerSender: 3,
    inboundWindowMs: 5_000,
};

describe('RhythmNudgeOutbox (doc 72 section 6)', () => {
    it('cools a shake per friend, a cheer on its own, and anything for a moment', () => {
        const out = new RhythmNudgeOutbox(CFG);
        expect(out.take('shake', 0, 'a')).toBe(true);
        expect(out.take('shake', 100, 'a')).toBe(false);
        // Another friend waits only for the short cooldown across all.
        expect(out.take('shake', 1_100, 'b')).toBe(false);
        expect(out.take('shake', 1_200, 'b')).toBe(true);
        expect(out.take('cheer', 2_400, undefined)).toBe(true);
        expect(out.take('cheer', 4_000)).toBe(false);
        expect(out.take('shake', 3_999, 'a')).toBe(false);
        expect(out.take('shake', 4_000, 'a')).toBe(true);
        expect(out.readyAt('shake', 'a')).toBe(8_000);
        expect(out.readyAt('cheer')).toBe(5_400);
    });

    it('spends nothing on a refused send', () => {
        const out = new RhythmNudgeOutbox(CFG);
        out.take('shake', 0, 'a');
        out.take('shake', 500, 'b');
        expect(out.take('shake', 1_200, 'b')).toBe(true);
    });

    it('reset clears every cooldown', () => {
        const out = new RhythmNudgeOutbox(CFG);
        out.take('cheer', 0);
        out.reset();
        expect(out.take('cheer', 1)).toBe(true);
    });
});

describe('RhythmNudgeInbox', () => {
    it('admits at most inboundPerSender a window from one sender, on a sliding window', () => {
        const box = new RhythmNudgeInbox(CFG);
        expect([0, 10, 20, 30, 40].map(t => box.admit('a', t))).toEqual([true, true, true, false, false]);
        // A refused one does not extend the window.
        expect(box.admit('a', 5_000)).toBe(true);
        expect(box.admit('a', 5_011)).toBe(true);
        expect(box.admit('a', 5_012)).toBe(false);
    });

    it('keeps each sender to its own window', () => {
        const box = new RhythmNudgeInbox(CFG);
        for (const t of [0, 1, 2]) box.admit('a', t);
        expect(box.admit('a', 3)).toBe(false);
        expect(box.admit('b', 3)).toBe(true);
        box.forget('a');
        expect(box.admit('a', 4)).toBe(true);
    });
});

describe('parseRhythmMessage: nudge', () => {
    const base = { version: RHYTHM_VERSION, kind: 'nudge', runId: 'run-1' };

    it('rebuilds a shake or a cheer from known fields only', () => {
        expect(parseRhythmMessage({ ...base, act: 'shake', extra: 'x' })).toEqual({ ...base, act: 'shake' });
        expect(parseRhythmMessage({ ...base, act: 'cheer' })).toEqual({ ...base, act: 'cheer' });
    });

    it('refuses an unknown act, a missing run, or another version', () => {
        expect(parseRhythmMessage({ ...base, act: 'explode' })).toBeNull();
        expect(parseRhythmMessage({ ...base, act: 'shake', runId: undefined })).toBeNull();
        expect(parseRhythmMessage({ ...base, act: 'shake', runId: 'x'.repeat(500) })).toBeNull();
        expect(parseRhythmMessage({ ...base, act: 'shake', version: RHYTHM_VERSION + 1 })).toBeNull();
    });
});

describe('nudge input', () => {
    it('keys: 1–3 shake that friend, C cheers, nothing else', () => {
        expect(nudgeForKey('Digit1')).toEqual({ act: 'shake', slot: 0 });
        expect(nudgeForKey('Numpad3')).toEqual({ act: 'shake', slot: 2 });
        expect(nudgeForKey('KeyC')).toEqual({ act: 'cheer' });
        expect(nudgeForKey('Digit4')).toBeNull();
        expect(nudgeForKey('KeyA')).toBeNull();
        expect(nudgeForKey('ArrowLeft')).toBeNull();
    });

    it('pad: the shoulders only, edge-detected', () => {
        const pad = (pressed: number[]) =>
            ({
                buttons: Array.from({ length: 17 }, (_, i) => ({ pressed: pressed.includes(i), value: pressed.includes(i) ? 1 : 0 })),
                axes: [0, 0, 0, 0],
            }) as unknown as Gamepad;
        const held = nudgeStateFromPad(pad([LibGamepadButton.RB, LibGamepadButton.RT]));
        expect(nudgeEdges(NO_NUDGES_HELD, held)).toEqual(['next', 'shake']);
        expect(nudgeEdges(held, held)).toEqual([]);
        // A lane button is never a nudge.
        expect(nudgeStateFromPad(pad([LibGamepadButton.A, LibGamepadButton.DPAD_LEFT]))).toEqual(NO_NUDGES_HELD);
        expect(nudgeStateFromPad(null)).toEqual(NO_NUDGES_HELD);
    });
});
