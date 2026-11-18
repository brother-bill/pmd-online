import type { StoryLine } from '../../../story/ui/dialog/story-text-dialog/story-text-dialog.component';
import { castLines, sceneLine, type SceneCastMember, type SceneLine } from '../../../story/scenes/story-staging';
import { overBackdrop } from '../../../story/scenes/story-backdrops';
import { SALTLIGHT_LAMP, type Act2LandingContext } from './act2-landing-cutscenes';

/**
 * A2-5e "Ampharos goes to Saltlight" (doc 68 §2.7, the second mirror of
 * §1): a dusk scene at the lighthouse after the act card. Ampharos and
 * Lanturn light it together for one night, the way they used to. They do
 * not get back together. The lamp holds past the second bell for the first
 * time (A2-1a: "by the second bell it's out"), and every night after.
 *
 * Like A2-1a (`playSaltlight`), it is told from the Landing over the
 * `saltlight-dusk` painting rather than on Saltlight's own map
 * (`SaltlightScene`, `region-saltlight`, which draws the lamp lit once this
 * beat has played): the same lamp colour, flaring over the lighthouse, and
 * this time it stays up while the painting lifts.
 * Every line is a key in `ACT2_SALTLIGHT_EPILOGUE_LINES` (the Script tab
 * imports it).
 */

export const ACT2_SALTLIGHT_EPILOGUE_CAST = {
    ampharos: { species: 'Ampharos', dexNo: 181 },
    lanturn: { species: 'Lanturn', dexNo: 171 },
} as const satisfies Record<string, SceneCastMember>;

export const ACT2_SALTLIGHT_EPILOGUE_DEX_NOS = Object.values(ACT2_SALTLIGHT_EPILOGUE_CAST).map(member => member.dexNo);

const ampharos = sceneLine('ampharos');
const lanturn = sceneLine('lanturn');
const partner = sceneLine('partner');
const narrator = sceneLine('narrator');

export const ACT2_SALTLIGHT_EPILOGUE_LINES = {
    open: [narrator('story.act2.epilogue.saltlight.open.1'), narrator('story.act2.epilogue.saltlight.open.2')],
    meet: [
        lanturn('story.act2.epilogue.saltlight.lanturn.1', 'Surprised'),
        ampharos('story.act2.epilogue.saltlight.ampharos.1'),
        ampharos('story.act2.epilogue.saltlight.ampharos.2'),
    ],
    lit: [narrator('story.act2.epilogue.saltlight.lit.1')],
    bell: [
        narrator('story.act2.epilogue.saltlight.bell.1'),
        lanturn('story.act2.epilogue.saltlight.lanturn.2', 'Surprised'),
    ],
    thanks: [
        ampharos('story.act2.epilogue.saltlight.ampharos.3', 'Happy'),
        lanturn('story.act2.epilogue.saltlight.lanturn.3'),
    ],
    close: [narrator('story.act2.epilogue.saltlight.close.1'), partner('story.act2.epilogue.saltlight.partner.1', 'Happy')],
} as const satisfies Record<string, readonly SceneLine[]>;

function linesFor(ctx: Act2LandingContext): (table: readonly SceneLine[]) => StoryLine[] {
    return castLines(ctx.script, ACT2_SALTLIGHT_EPILOGUE_CAST, ctx.speciesName);
}

/** The scene, over the painting: the lamp comes up, holds past the second bell, and the painting lifts. */
export async function playSaltlightEpilogue(ctx: Act2LandingContext): Promise<void> {
    const say = linesFor(ctx);
    const L = ACT2_SALTLIGHT_EPILOGUE_LINES;
    const still = ctx.reducedMotion();
    const black = await overBackdrop(ctx.scene, 'saltlight-dusk', still ? 0 : 700);
    try {
        await ctx.say(say(L.open));
        await ctx.say(say(L.meet));
        // Two of them at the lamp: it comes up brighter than it ever did alone.
        await black.flare(SALTLIGHT_LAMP, { peak: 0.6, inMs: still ? 0 : 900, holdMs: 600, outMs: still ? 0 : 600 });
        await ctx.say(say(L.lit));
        // The second bell, and this time the light holds.
        await black.flare(SALTLIGHT_LAMP, { peak: 0.55, inMs: still ? 0 : 300, holdMs: still ? 0 : 1200, outMs: still ? 0 : 1200 });
        await ctx.say(say(L.bell));
        await ctx.say(say(L.thanks));
        await black.lift(still ? 0 : 900);
        await ctx.say(say(L.close));
    } finally {
        black.destroy();
        ctx.restoreCamera();
    }
}
