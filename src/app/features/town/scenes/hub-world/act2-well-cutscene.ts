import type { StoryLine } from '../../../../shared/components/dialog/story-text-dialog/story-text-dialog.component';
import { castLines, lightScene, sceneLine, type SceneLine } from '../../../../core/scenes/base/story-staging';
import type { StagePoint } from '../../../../shared/lib/dungeon/cutscene/cutscene-stage';
import type { Act2SquareContext } from './act2-square-cutscenes';

/**
 * A2-5d "The old well" (doc 68 §2.7): the act finale, the square at night.
 * The Partner on the well's rim, the act's one long two-person scene, the
 * thesis said for the first time, and the bell that does not ring. Then
 * the act card (the square opens it, `ActCompleteDialogComponent`).
 *
 * The camera pans to the well itself (`opts.well`: the scene passes
 * `OLD_WELL_POINT`, the plaza's bottom-right corner since owner 2026-11-04)
 * and holds there; nobody is staged on it, the narrator puts the Partner on
 * the rim.
 */

/** The hero's answer on the rim (doc 68 §2.9): the Partner remembers it at Dialga's door. */
export const WELL_REPLY_CHOICE = {
    id: 'well-reply',
    promptKey: 'story.act2.well.ask',
    options: ['unwish', 'met', 'sit'] as const,
} as const;
export type WellReply = (typeof WELL_REPLY_CHOICE.options)[number];

const partner = sceneLine('partner');
const narrator = sceneLine('narrator');

export const ACT2_WELL_LINES = {
    open: [narrator('story.act2.well.open.1'), narrator('story.act2.well.open.2'), narrator('story.act2.well.open.3')],
    /** Act 1's promise kept (`bell-response` = ask): whose bell it is. */
    bell: [partner('story.act2.well.bell.1', 'Sad'), partner('story.act2.well.bell.2')],
    sit: [narrator('story.act2.well.reply.sit.1')],
    close: [
        partner('story.act2.well.close.1'),
        partner('story.act2.well.close.2', 'Sad'),
        partner('story.act2.well.close.3', 'Happy'),
        narrator('story.act2.well.close.4'),
    ],
} as const satisfies Record<string, readonly SceneLine[]>;

function linesFor(ctx: Act2SquareContext): (table: readonly SceneLine[]) => StoryLine[] {
    return castLines(ctx.script, {}, ctx.speciesName);
}

/** The scene. Resolves with the hero's `well-reply`, null when the box closed unanswered. */
export async function playOldWell(
    ctx: Act2SquareContext,
    opts: { well: StagePoint; keptBellPromise: boolean },
): Promise<WellReply | null> {
    const say = linesFor(ctx);
    const L = ACT2_WELL_LINES;
    const light = lightScene(ctx.scene, 'night', { reducedMotion: ctx.reducedMotion() });
    ctx.playNightTheme();
    try {
        await ctx.director.panTo(opts.well, ctx.reducedMotion() ? 0 : 700);
        await ctx.say(say(L.open));
        if (opts.keptBellPromise) await ctx.say(say(L.bell));
        const result = await ctx.say([
            ctx.script.choice(
                WELL_REPLY_CHOICE.id,
                WELL_REPLY_CHOICE.promptKey,
                [...WELL_REPLY_CHOICE.options],
                ctx.script.cast.partner,
                'Sad',
            ),
        ]);
        const picked = result[WELL_REPLY_CHOICE.id];
        const reply = (WELL_REPLY_CHOICE.options as readonly string[]).includes(picked ?? '') ? (picked as WellReply) : null;
        if (reply === 'sit') await ctx.say(say(L.sit));
        await ctx.say(say(L.close));
        // The camera holds on the bell anyway.
        await ctx.director.wait(ctx.reducedMotion() ? 200 : 1400);
        return reply;
    } finally {
        light.destroy();
        ctx.restoreTheme();
        ctx.restoreCamera();
    }
}
