import type { StoryLine } from '../../../story/ui/dialog/story-text-dialog/story-text-dialog.component';
import { castLines, lightScene, sceneLine, type SceneCastMember, type SceneLine } from '../../../story/scenes/story-staging';
import type { Act2SquareContext } from './act2-square-cutscenes';
import { TM_KECLEON_CAST } from '../../../../shared/config/shops/kecleon-shop.config';

/**
 * A2-5e "The Kecleon brothers' dinner" (doc 68 §2.7, the second mirror of
 * §1): the square at dusk, the first entry after the act card. One table in
 * front of the stall the brothers share, no apology, and its two counters
 * stay two. It pays off
 * Jirachi's day 2 ("…I wish he'd come for dinner." "Doors that size, you
 * open yourself."), and closes on Persian filing the Old Well's water rights.
 *
 * The brothers are the square's own station NPCs (`shop`, `tmshop`): they are
 * reacted over where they stand, never staged twice. Every line is a key in
 * `ACT2_DINNER_LINES` (the Script tab imports it).
 */

export const ACT2_DINNER_CAST = {
    kecleon: { species: 'Kecleon', dexNo: 352 },
    tmshop: TM_KECLEON_CAST,
    persian: { species: 'Persian', dexNo: 53 },
} as const satisfies Record<string, SceneCastMember>;

export const ACT2_DINNER_DEX_NOS = [...new Set(Object.values(ACT2_DINNER_CAST).map(member => member.dexNo))];

const kecleon = sceneLine('kecleon');
const tmshop = sceneLine('tmshop');
const persian = sceneLine('persian');
const partner = sceneLine('partner');
const narrator = sceneLine('narrator');

export const ACT2_DINNER_LINES = {
    open: [narrator('story.act2.epilogue.dinner.open.1')],
    table: [
        kecleon('story.act2.epilogue.dinner.kecleon.1', 'Happy'),
        tmshop('story.act2.epilogue.dinner.tmshop.1'),
        kecleon('story.act2.epilogue.dinner.kecleon.2'),
    ],
    meal: [
        narrator('story.act2.epilogue.dinner.meal.1'),
        tmshop('story.act2.epilogue.dinner.tmshop.2'),
        kecleon('story.act2.epilogue.dinner.kecleon.3', 'Happy'),
        // The little dance again (doc 71 §23), and the Partner starts counting.
        narrator('story.act2.epilogue.dinner.meal.2'),
        partner('story.act2.epilogue.dinner.meal.3', 'Happy'),
    ],
    morning: [
        narrator('story.act2.epilogue.dinner.morning.1'),
        kecleon('story.act2.epilogue.dinner.kecleon.4'),
        persian('story.act2.epilogue.dinner.persian.1'),
    ],
    close: [partner('story.act2.epilogue.dinner.partner.1', 'Happy')],
} as const satisfies Record<string, readonly SceneLine[]>;

function linesFor(ctx: Act2SquareContext): (table: readonly SceneLine[]) => StoryLine[] {
    return castLines(ctx.script, ACT2_DINNER_CAST, ctx.speciesName);
}

/** The scene: dusk over the square, the table in front of the brothers' stall, then the next morning. */
export async function playKecleonDinner(ctx: Act2SquareContext): Promise<void> {
    const say = linesFor(ctx);
    const L = ACT2_DINNER_LINES;
    const still = ctx.reducedMotion();
    const light = lightScene(ctx.scene, 'dusk', { reducedMotion: still });
    try {
        const shop = ctx.npcAt('shop');
        const tms = ctx.npcAt('tmshop');
        if (shop) await ctx.director.panTo(shop, still ? 0 : 700);
        await ctx.say(say(L.open));
        if (shop) await ctx.director.emote(shop, '♪', 600);
        await ctx.say(say(L.table));
        await ctx.say(say(L.meal));
        light.destroy();
        // The next morning: the square's own light again.
        if (tms) await ctx.director.emote(tms, '!', 600);
        await ctx.say(say(L.morning));
        await ctx.say(say(L.close));
    } finally {
        light.destroy();
        ctx.restoreCamera();
    }
}
