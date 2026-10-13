import { describe, expect, it, vi } from 'vitest';
import { INTRO_BEAT, introOwed } from './intro-owed';

/**
 * Who gets sent to the beach. The real-service half — a save carrying the
 * old square cold open's beat is never sent — is in
 * `story-director.service.spec.ts`, against the real `StoryStateService`.
 */
function story(opts: { beats?: string[]; cast?: boolean }) {
    return {
        hasBeat: vi.fn(async (beat: string) => (opts.beats ?? []).includes(beat)),
        cast: vi.fn(async () => (opts.cast === false ? null : { original: {}, current: {} })),
    };
}

describe('introOwed', () => {
    it('is the beat the old cold open wrote, so returning saves keep it spent', () => {
        expect(INTRO_BEAT).toBe('act1.awakening');
    });

    it('sends a fresh save with a Partner to the beach', async () => {
        expect(await introOwed(story({}))).toBe(true);
    });

    it('never sends a save that has played it, and reads nothing else to say so', async () => {
        const spent = story({ beats: [INTRO_BEAT] });
        expect(await introOwed(spent)).toBe(false);
        // `cast()` can stamp the cast anchors on a legacy save: a returning
        // player's Play must not write.
        expect(spent.cast).not.toHaveBeenCalled();
    });

    it('leaves a save with no Partner (or no quiz) in the square', async () => {
        expect(await introOwed(story({ cast: false }))).toBe(false);
    });
});
