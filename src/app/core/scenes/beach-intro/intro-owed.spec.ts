import { describe, expect, it, vi } from 'vitest';
import { INTRO_BEAT, TUTORIAL_BEAT, beachOwed } from './intro-owed';

/**
 * Who gets sent to the beach, and for what: beach → plea → tutorial B1F →
 * … → rescue found → square. The real-service half — a save carrying the
 * old square cold open's beat is never sent for it — is in
 * `story-director.service.spec.ts`, against the real `StoryStateService`.
 */
function story(opts: { beats?: string[]; cast?: boolean; flags?: string[] }) {
    return {
        story: {
            hasBeat: vi.fn(async (beat: string) => (opts.beats ?? []).includes(beat)),
            cast: vi.fn(async () => (opts.cast === false ? null : { original: {}, current: {} })),
        },
        flags: { getStoryFlag: vi.fn(async (flag: string) => (opts.flags ?? []).includes(flag)) },
    };
}

const ask = (save: ReturnType<typeof story>) => beachOwed(save.story, save.flags);

describe('beachOwed', () => {
    it('is the beat the old cold open wrote, so returning saves keep it spent', () => {
        expect(INTRO_BEAT).toBe('act1.awakening');
        expect(TUTORIAL_BEAT).toBe('act1.tutorial');
    });

    it('sends a fresh save with a Partner to the beach for the cold open', async () => {
        expect(await ask(story({}))).toBe('awakening');
    });

    it('sends a save that woke up but has not found the child back for the plea', async () => {
        // The old order's mid-intro save (arrived in the square, plea
        // unanswered), a save that answered the old "A little later" (the
        // answer was never persisted, owner playtest 2026-10-17), and a
        // tutorial that came home without the child all look the same: the
        // cold open spent, nothing else.
        expect(await ask(story({ beats: [INTRO_BEAT] }))).toBe('plea');
    });

    it('lets the square have the rescue once the child is found, before it is paid', async () => {
        expect(await ask(story({ beats: [INTRO_BEAT], flags: ['tutorial-child-found'] }))).toBeNull();
    });

    it('never sends a save with the rescue recorded (paid, skipped or grandfathered), and reads no cast to say so', async () => {
        const spent = story({ beats: [INTRO_BEAT, TUTORIAL_BEAT] });
        expect(await ask(spent)).toBeNull();
        // `cast()` can stamp the cast anchors on a legacy save: a returning
        // player's Play must not write.
        expect(spent.story.cast).not.toHaveBeenCalled();
        expect(spent.flags.getStoryFlag).not.toHaveBeenCalled();
    });

    it('leaves a save with no Partner (or no quiz) in the square', async () => {
        expect(await ask(story({ cast: false }))).toBeNull();
        expect(await ask(story({ beats: [INTRO_BEAT], cast: false }))).toBeNull();
    });
});
