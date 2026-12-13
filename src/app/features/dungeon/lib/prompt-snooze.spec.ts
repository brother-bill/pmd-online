import { describe, expect, it } from 'vitest';
import { isPromptSnoozed, readPromptSnoozedUntil, snoozePrompt } from './prompt-snooze';

/** The device-local 24-hour snooze two prompts share (carried Poké, friendly fire). */
describe('prompt snooze', () => {
    const DAY = 24 * 60 * 60 * 1000;
    const T = 1_800_000_000_000;

    function memory() {
        const store = new Map<string, string>();
        return { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v) };
    }

    it('stamps now + the snooze under its own key, and each key is its own', () => {
        const storage = memory();
        snoozePrompt('a', T, DAY, storage);
        expect(readPromptSnoozedUntil('a', storage)).toBe(T + DAY);
        expect(readPromptSnoozedUntil('b', storage)).toBe(0);
    });

    it('is away until exactly the stamp, then back', () => {
        expect(isPromptSnoozed(T, 0, DAY)).toBe(false);
        expect(isPromptSnoozed(T, T + DAY, DAY)).toBe(true);
        expect(isPromptSnoozed(T + DAY - 1, T + DAY, DAY)).toBe(true);
        expect(isPromptSnoozed(T + DAY, T + DAY, DAY)).toBe(false);
    });

    it('a stamp further off than the snooze (a clock set back) counts as expired', () => {
        expect(isPromptSnoozed(T, T + DAY + 1, DAY)).toBe(false);
    });

    it('blocked, missing or garbled storage never throws and never snoozes', () => {
        const blocked = {
            getItem: () => {
                throw new Error('blocked');
            },
            setItem: () => {
                throw new Error('blocked');
            },
        };
        expect(() => snoozePrompt('a', T, DAY, blocked)).not.toThrow();
        expect(readPromptSnoozedUntil('a', blocked)).toBe(0);
        expect(readPromptSnoozedUntil('a', null)).toBe(0);
        expect(readPromptSnoozedUntil('a', { getItem: () => 'nonsense' })).toBe(0);
        expect(readPromptSnoozedUntil('a', { getItem: () => '-5' })).toBe(0);
    });
});
