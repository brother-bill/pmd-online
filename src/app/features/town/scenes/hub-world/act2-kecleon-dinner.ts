import type { StoryLine } from '../../../story/ui/dialog/story-text-dialog/story-text-dialog.component';
import { castLines, lightScene, sceneLine, type SceneCastMember, type SceneLine } from '../../../story/scenes/story-staging';
import type { Act2SquareContext } from './act2-square-cutscenes';
import { TM_KECLEON_CAST } from '../../../../shared/config/shops/kecleon-shop.config';
import { LITTLE_DANCE_ANIMATIONS, SPRITE_STILL_ANIMATIONS } from '../../../../shared/config/sprite-animation-sets';
import type { CutsceneAnimationDecl, StageActor, StagePoint } from '../../../../shared/lib/cutscene-stage/cutscene-stage';
import { spriteVariantFor } from '../../../../shared/lib/sprites/sprite-variant';
import type { StoryScript } from '../../../story/lib/story-script';
import { bounded } from '../../../../core/scenes/base/camera-fade';
import { cueLines } from './line-cues';

/**
 * A2-5e "The Kecleon brothers' dinner" (doc 68 §2.7, the second mirror of
 * §1): the square at dusk, the first entry after the act card. One table in
 * front of the stall the brothers share, no apology, and its two counters
 * stay two. It pays off
 * Jirachi's day 2 ("…I wish he'd come for dinner." "Doors that size, you
 * open yourself."), and closes on Persian filing the Old Well's water rights.
 *
 * The brothers are the square's own station NPCs (`shop`, `tmshop`): they are
 * reacted over where they stand, never staged twice. The hero and the
 * Partner sit at the table in front of the stall (`DINNER_MARKS`), facing
 * the brothers, while the walker waits where it arrived, and on the tarts
 * the hero's feet do the little dance (doc 71 §23; the two-step alone under
 * Reduce motion). Every line is a key in `ACT2_DINNER_LINES` (the Script
 * tab imports it).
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

/** Where in `ACT2_DINNER_LINES.meal` the hero's feet do the little dance ("Your feet do the little two-step under the table again"). */
export const DINNER_DANCE_LINE = ACT2_DINNER_LINES.meal.findIndex(line => line.key === 'story.act2.epilogue.dinner.meal.2');

/**
 * The pair at the table, world px from the stall (the middle of the two
 * counters, or the green Kecleon's alone): side by side, in front of it,
 * facing the brothers. Each is spawned on the nearest ground to its mark.
 */
export const DINNER_MARKS = {
    hero: { x: -12, y: 36 },
    partner: { x: 12, y: 36 },
} as const satisfies Record<string, StagePoint>;

/** What the dinner loads (declared by the square's dispatcher): the pair sit and turn (Idle); the hero does the little dance. */
export function kecleonDinnerAnimations(script: StoryScript): CutsceneAnimationDecl {
    const hero = script.cast.hero.species;
    const partner = script.cast.partner.species;
    const dance = [...SPRITE_STILL_ANIMATIONS, ...LITTLE_DANCE_ANIMATIONS];
    return hero === partner
        ? [{ species: hero, animations: dance }]
        : [{ species: hero, animations: dance }, { species: partner, animations: SPRITE_STILL_ANIMATIONS }];
}

function linesFor(ctx: Act2SquareContext): (table: readonly SceneLine[]) => StoryLine[] {
    return castLines(ctx.script, ACT2_DINNER_CAST, ctx.speciesName);
}

/** The scene: dusk over the square, the table in front of the brothers' stall, then the next morning. */
export async function playKecleonDinner(ctx: Act2SquareContext): Promise<void> {
    const say = linesFor(ctx);
    const L = ACT2_DINNER_LINES;
    const still = ctx.reducedMotion();
    const light = lightScene(ctx.scene, 'dusk', { reducedMotion: still });
    const seated: StageActor[] = [];
    try {
        const shop = ctx.npcAt('shop');
        const tms = ctx.npcAt('tmshop');
        const stall = shop && tms ? { x: (shop.x + tms.x) / 2, y: shop.y } : shop;
        const [hero, partner] = stall ? await seatPair(ctx, stall) : [null, null];
        for (const actor of [hero, partner]) if (actor) seated.push(actor);
        if (hero) ctx.setPlayerVisible(false);
        if (shop) await ctx.director.panTo(shop, still ? 0 : 700);
        await ctx.say(say(L.open));
        if (shop) await ctx.director.emote(shop, '♪', 600);
        await ctx.say(say(L.table));
        await ctx.say(
            cueLines(say(L.meal), {
                [DINNER_DANCE_LINE]: () => {
                    if (hero) void ctx.director.dance(hero, { facing: 'up', reducedMotion: still });
                },
                // "That's twice now. I'm keeping count."
                [DINNER_DANCE_LINE + 1]: () => {
                    if (hero && partner) partner.faceToward(hero.position);
                },
            }),
        );
        partner?.face('up');
        light.destroy();
        // The next morning: the square's own light again.
        if (tms) await ctx.director.emote(tms, '!', 600);
        await ctx.say(say(L.morning));
        await ctx.say(say(L.close));
    } finally {
        for (const actor of seated) ctx.stage.remove(actor);
        ctx.setPlayerVisible(true);
        light.destroy();
        ctx.restoreCamera();
    }
}

/** The hero and the Partner at the table (`DINNER_MARKS`), facing the stall; null for a sprite that will not load. */
async function seatPair(ctx: Act2SquareContext, stall: StagePoint): Promise<[StageActor | null, StageActor | null]> {
    const { script, stage } = ctx;
    const at = (who: keyof typeof DINNER_MARKS): StagePoint => ({ x: stall.x + DINNER_MARKS[who].x, y: stall.y + DINNER_MARKS[who].y });
    // Depth 40 = the town NPC layer, above the map's "Above Player" tiles.
    const [hero, partner] = await Promise.all([
        bounded(stage.spawn(script.cast.hero.species, at('hero'), { facing: 'up', depth: 40, variant: spriteVariantFor(script.cast.hero) })),
        bounded(stage.spawn(script.cast.partner.species, at('partner'), { facing: 'up', depth: 40, variant: spriteVariantFor(script.cast.partner) })),
    ]);
    return [hero ?? null, partner ?? null];
}
