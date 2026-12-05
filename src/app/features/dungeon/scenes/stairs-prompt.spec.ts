import { describe, expect, it, vi } from 'vitest';
import { confirmStairs, stairsPrompt } from './stairs-prompt';
import { enNode } from '../../../../testing/en-pack';

/** The English pack's own rows, so the spec reads what a player reads. */
function t(key: string, params: Record<string, unknown> = {}): string {
    const row = enNode(key);
    if (typeof row !== 'string') throw new Error(`no English row for ${key}`);
    return row.replace(/\{\{(\w+)\}\}/g, (_, name: string) => String(params[name]));
}

describe('stairsPrompt — "Proceed to the next floor?" (#5511)', () => {
    it('solo: asks to go on, with no note', () => {
        const prompt = stairsPrompt(t);
        expect(prompt.title).toBe('Stairs');
        expect(prompt.body).toBe('Proceed to the next floor?');
        expect(prompt.confirmLabel).toBe('Proceed');
        expect(prompt.cancelLabel).toBe('Cancel');
        expect(prompt.note).toBeUndefined();
    });

    it('in a stairs vote: the same question, and the note says the team goes on anyway', () => {
        const prompt = stairsPrompt(t, 7.2);
        expect(prompt.body).toBe('Proceed to the next floor?');
        // Whole seconds, rounded up: "0s" while time is left would be a lie.
        expect(prompt.note).toBe('The team leaves in 8s either way.');
        expect(stairsPrompt(t, -1).note).toBe('The team leaves in 0s either way.');
    });

    it('opens on Cancel: a press already on its way must not leave the floor', () => {
        expect(stairsPrompt(t).defaultTo).toBe('cancel');
    });
});

describe('confirmStairs — the dungeon\'s answer', () => {
    it('no vote open (solo, or a party nobody has led down yet): the plain question, and its answer', async () => {
        for (const answer of [true, false, null]) {
            const confirm = vi.fn(async () => answer);
            await expect(confirmStairs({ voteSecondsLeft: () => undefined, confirm, t })).resolves.toBe(answer);
            expect(confirm).toHaveBeenCalledOnce();
            expect(confirm).toHaveBeenCalledWith(stairsPrompt(t));
        }
    });

    it('a party\'s vote open: asked all the same, with its countdown in the note (ticket stairs-prompt-party)', async () => {
        const confirm = vi.fn(async () => false);
        await expect(confirmStairs({ voteSecondsLeft: () => 6.5, confirm, t })).resolves.toBe(false);
        expect(confirm).toHaveBeenCalledOnce();
        expect(confirm).toHaveBeenCalledWith(stairsPrompt(t, 6.5));
    });
});
