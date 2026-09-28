import { signal } from '@angular/core';
import { describe, expect, it, vi } from 'vitest';

import { BulletinBoardDialogComponent } from './bulletin-board-dialog.component';
import { fakeStoryDirector } from '../../../../../testing/fake-story-director';

// The component module reaches the EventBus, which extends Phaser's emitter.
vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);

/**
 * The board is a story moment (`station` / `board`, doc 35 §2.1): A1-8's
 * posting and its cancellation play when the director hands them out, behind
 * the board's own dungeon-6 gate, and the note is the same one on the same
 * visits as before.
 *
 * The director is the real scheduling function over the shipped campaigns
 * (`fakeStoryDirector`); `initWrongness` is driven through the prototype over
 * a stand-in, so no TestBed is needed for a method that touches four fields.
 */

/** Every required Act 1 beat: the campaign reads as complete. */
const ACT1_DONE = [
    'act1.awakening',
    'act1.bidoof',
    'act1.alakazam-sighting',
    'act1.guild-induction',
    'act1.first-graypatch',
    'act1.vignette-bell',
    'act1.mewtwo',
    'act1.lugia',
];

function makeBoard(options: { held?: string[]; unlocked?: number } = {}) {
    const director = fakeStoryDirector(options);
    const marked: string[] = [];
    const board = Object.assign(Object.create(BulletinBoardDialogComponent.prototype), {
        progress: { highestUnlockedIndex: () => options.unlocked ?? 6 },
        storyDirector: director,
        storyState: {
            hasBeat: async (beat: string) => director.beats.has(beat),
            markBeat: vi.fn(async (beat: string) => {
                marked.push(beat);
                director.beats.add(beat);
            }),
        },
        trans: { instant: (key: string) => key },
        wrongnessNote: signal<string | null>(null),
    }) as BulletinBoardDialogComponent;
    const open = async () => {
        (board as unknown as { wrongnessNote: ReturnType<typeof signal> }).wrongnessNote.set(null);
        await (
            BulletinBoardDialogComponent.prototype as unknown as {
                initWrongness(): Promise<void>;
            }
        ).initWrongness.call(board);
        return (board as unknown as { wrongnessNote: () => string | null }).wrongnessNote();
    };
    return { open, director, marked };
}

describe('BulletinBoardDialogComponent station moment — A1-8 wrongness', () => {
    it('raises station/board and posts, then cancels, through the director', async () => {
        const { open, director, marked } = makeBoard({ held: ['act1.vignette-bell'] });

        const notes = [await open(), await open(), await open()];

        expect(director.moments[0]).toEqual({ kind: 'station', where: 'board' });
        expect(notes).toEqual([
            'story.act1.wrongness1.post',
            'story.act1.wrongness1.cancel',
            null,
        ]);
        expect(director.playedIds()).toEqual(['act1.wrongness-posted', 'act1.wrongness-1']);
        expect(marked).toEqual([]);
    });

    it('raises nothing before dungeon 6 is open', async () => {
        const { open, director, marked } = makeBoard({
            held: ['act1.vignette-bell'],
            unlocked: 5,
        });

        expect(await open()).toBeNull();
        expect(director.moments).toEqual([]);
        expect(marked).toEqual([]);
    });

    it('still posts behind its own gate where the registry stand-in has not played', async () => {
        // The registry gates the posting on the bell, the nearest thing it
        // can write to "dungeon 6 is open"; the board's gate still rules.
        const { open, director, marked } = makeBoard();

        expect(await open()).toBe('story.act1.wrongness1.post');
        expect(director.played).not.toHaveBeenCalled();
        expect(marked).toEqual(['act1.wrongness-posted']);

        // …and the cancellation, whose registry gate is only the posting,
        // comes back through the director.
        expect(await open()).toBe('story.act1.wrongness1.cancel');
        expect(director.playedIds()).toEqual(['act1.wrongness-1']);
    });

    it('still posts after Act 1 is complete, when the director offers nothing', async () => {
        const { open, director, marked } = makeBoard({ held: ACT1_DONE });

        expect(await open()).toBe('story.act1.wrongness1.post');
        expect(await open()).toBe('story.act1.wrongness1.cancel');
        expect(director.played).not.toHaveBeenCalled();
        expect(marked).toEqual(['act1.wrongness-posted', 'act1.wrongness-1']);
    });
});
