import { describe, expect, it } from 'vitest';
import { BALANCE } from '../../config/balance.config';
import { ConfirmGrace } from './confirm-grace';

/**
 * The yes/no prompt's answer gate, press by press (owner 2026-09-23: a
 * Reviver Seed spent by the attack press still held when the question
 * opened). `dialog-confirm-grace.spec.ts` is the same rules through the real
 * dialog; this is the arithmetic.
 */
const GRACE = BALANCE.confirmGraceMs;
const OPEN = 10_000;

describe('ConfirmGrace', () => {
    describe('the pad', () => {
        it('refuses a fresh press inside the grace window', () => {
            const grace = new ConfirmGrace(OPEN, false);
            expect(grace.pad(true, OPEN + GRACE - 1)).toBe(false);
            // …and holding it past the window is still that same press.
            expect(grace.pad(true, OPEN + GRACE + 100)).toBe(false);
            expect(grace.pad(false, OPEN + GRACE + 150)).toBe(false);
            expect(grace.pad(true, OPEN + GRACE + 200)).toBe(true);
        });

        it('refuses an A held from before the prompt, however long it repeats', () => {
            const grace = new ConfirmGrace(OPEN, true);
            // LibGamepadService re-emits "down" while a button is held.
            for (const t of [GRACE, GRACE * 2, GRACE * 4]) {
                expect(grace.pad(true, OPEN + t)).toBe(false);
            }
            expect(grace.pad(false, OPEN + GRACE * 5)).toBe(false);
            expect(grace.pad(true, OPEN + GRACE * 6)).toBe(true);
        });

        it('takes the first press of a pad that was at rest when the prompt opened', () => {
            const grace = new ConfirmGrace(OPEN, false);
            expect(grace.pad(true, OPEN + GRACE)).toBe(true);
        });
    });

    describe('the keyboard', () => {
        it('refuses an auto-repeat — a key held from before the prompt', () => {
            const grace = new ConfirmGrace(OPEN, false);
            expect(grace.keydown({ key: 'Enter', repeat: true }, OPEN + GRACE * 4)).toBe(false);
            expect(grace.keydown({ key: 'Enter' }, OPEN + GRACE * 4)).toBe(true);
        });

        it('refuses a fresh press inside the grace window', () => {
            const grace = new ConfirmGrace(OPEN, false);
            expect(grace.keydown({ key: 'Enter' }, OPEN + 1)).toBe(false);
            expect(grace.keydown({ key: 'Enter' }, OPEN + GRACE)).toBe(true);
        });

        it('lets a keyup answer only for a keydown it accepted (Space clicks on keyup)', () => {
            const grace = new ConfirmGrace(OPEN, false);
            // Space held over the opening: its keyup is the one that would click.
            expect(grace.keyup({ key: ' ' })).toBe(false);
            // Pressed too soon: refused down, refused up.
            expect(grace.keydown({ key: ' ' }, OPEN + 10)).toBe(false);
            expect(grace.keyup({ key: ' ' })).toBe(false);
            // A real press: both halves count, once.
            expect(grace.keydown({ key: ' ' }, OPEN + GRACE)).toBe(true);
            expect(grace.keyup({ key: ' ' })).toBe(true);
            expect(grace.keyup({ key: ' ' })).toBe(false);
        });

        it('only speaks for the keys that activate a button', () => {
            expect(ConfirmGrace.activates('Enter')).toBe(true);
            expect(ConfirmGrace.activates(' ')).toBe(true);
            expect(ConfirmGrace.activates('Tab')).toBe(false);
            expect(ConfirmGrace.activates('ArrowLeft')).toBe(false);
            expect(ConfirmGrace.activates('Escape')).toBe(false);
        });
    });
});
