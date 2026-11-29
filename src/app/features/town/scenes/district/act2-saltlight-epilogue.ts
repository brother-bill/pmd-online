import type { StoryLine } from '../../../story/ui/dialog/story-text-dialog/story-text-dialog.component';
import { castLines, sceneLine, sceneThought, type BackdropPoint, type HeldBlack, type SceneCastMember, type SceneLine } from '../../../story/scenes/story-staging';
import { overBackdrop } from '../../../story/scenes/story-backdrops';
import type { CutsceneAnimationDecl, StageActor } from '../../../../shared/lib/cutscene-stage/cutscene-stage';
import { CUTSCENE_WALK_ANIMATIONS } from '../../../../shared/config/sprite-animation-sets';
import { stageInPainting } from '../hub-world/act2-shore-cutscenes';
import { SALTLIGHT_LAMP, type Act2LandingContext } from './act2-landing-cutscenes';
import { lightSaltlightLamp, type SaltlightLamp } from './saltlight-lamp-light';

/**
 * A2-5e "Ampharos goes to Saltlight" (doc 68 §2.7, the second mirror of
 * §1): a dusk scene at the lighthouse after the act card. Ampharos and
 * Lanturn light it together for one night, the way they used to. They do
 * not get back together. The lamp holds past the second bell for the first
 * time (A2-1a: "by the second bell it's out"), and every night after.
 *
 * Since R85 the Landing hands it to Saltlight's own map (`SaltlightScene`,
 * `playSaltlightEpilogueOnMap` in `saltlight-region-cutscenes.ts`, with these
 * lines), which draws the lamp lit once this beat has played. What follows
 * is the telling over the `saltlight-dusk` painting that the Landing falls
 * back to while Saltlight's painting will not load. Unlike A2-1a, whose
 * lamp is a flare over the whole screen, this one is lit ON the painting
 * (owner R17, point 60): a halo at
 * the lantern room and a beam turning over the sea (`saltlight-lamp-light.ts`),
 * which dips at the second bell and holds. Ampharos walks up the cliff path
 * to it, and home again under the close, with the light at his back. The
 * light stays up while the painting lifts; only the Partner's line, said
 * looking up the coast, is on the Landing. On plain black (the painting
 * not loaded) the lamp is the old screen flare and nobody is staged.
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
const hero = sceneLine('hero');
const heroThinks = sceneThought('hero');
const narrator = sceneLine('narrator');

export const ACT2_SALTLIGHT_EPILOGUE_LINES = {
    open: [narrator('story.act2.epilogue.saltlight.open.1'), narrator('story.act2.epilogue.saltlight.open.2')],
    /**
     * Owner playtest 2026-11-29 (point 60, "no context or anything
     * explained"): who the two are to each other, and why the lamp mattered,
     * asked by the hero and answered by the Partner, with Latios's rule from
     * A2-2d (held by one, it hangs by a thread) as the reminder.
     */
    why: [
        hero('story.act2.epilogue.saltlight.why.1', 'Surprised'),
        partner('story.act2.epilogue.saltlight.why.2'),
        partner('story.act2.epilogue.saltlight.why.3', 'Sad'),
        hero('story.act2.epilogue.saltlight.why.4'),
        partner('story.act2.epilogue.saltlight.why.5'),
        heroThinks('story.act2.epilogue.saltlight.why.6'),
    ],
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
    /** The hero's wrong guess (they are back together), which the close corrects. */
    watch: [
        partner('story.act2.epilogue.saltlight.watch.1', 'Surprised'),
        hero('story.act2.epilogue.saltlight.watch.2'),
        partner('story.act2.epilogue.saltlight.watch.3', 'Happy'),
    ],
    thanks: [
        ampharos('story.act2.epilogue.saltlight.ampharos.3', 'Happy'),
        lanturn('story.act2.epilogue.saltlight.lanturn.3'),
    ],
    close: [
        narrator('story.act2.epilogue.saltlight.close.1'),
        partner('story.act2.epilogue.saltlight.partner.1', 'Happy'),
        // He goes home, and it holds: what the scene is for, said by the two who watched.
        hero('story.act2.epilogue.saltlight.home.1', 'Surprised'),
        partner('story.act2.epilogue.saltlight.home.2'),
        heroThinks('story.act2.epilogue.saltlight.home.3'),
    ],
} as const satisfies Record<string, readonly SceneLine[]>;

function linesFor(ctx: Act2LandingContext): (table: readonly SceneLine[]) => StoryLine[] {
    return castLines(ctx.script, ACT2_SALTLIGHT_EPILOGUE_CAST, ctx.speciesName);
}

/** Ampharos on the painting (painting px): up the cliff path to the lighthouse's foot, and home again. */
export const SALTLIGHT_EPILOGUE_STAGING = {
    ampharos: {
        species: 'Ampharos',
        /** Where the open finds him, on the path below the lighthouse. */
        path: { x: 52, y: 57 },
        /** At the lighthouse's foot, looking up at the lamp. */
        at: { x: 80, y: 50 },
        /** Off the painting's left edge, back down the coast road. */
        home: { x: -16, y: 66 },
        /** A small figure under the tower, not a giant beside it. */
        scale: 0.5,
        walkUpMs: 2600,
        walkHomeMs: 5200,
    },
} as const satisfies Record<
    string,
    { species: string; path: BackdropPoint; at: BackdropPoint; home: BackdropPoint; scale: number; walkUpMs: number; walkHomeMs: number }
>;

/** What the scene loads before it plays (`LandingScene` passes it to `runStoryScene`): Ampharos walks. */
export const SALTLIGHT_EPILOGUE_ANIMATIONS: CutsceneAnimationDecl = [{ species: 'Ampharos', animations: CUTSCENE_WALK_ANIMATIONS }];

/**
 * Stand Ampharos on the painting at the path, or null: plain black, a
 * stage-less context, or a sprite that will not load in time.
 */
async function stageAmpharos(ctx: Act2LandingContext, held: HeldBlack, still: boolean): Promise<StageActor | null> {
    if (!ctx.stage || !held.hasBackdrop) return null;
    const A = SALTLIGHT_EPILOGUE_STAGING.ampharos;
    // Spawned where the walker stands (it is off the painting at once), as the Clash's cast spawns at the gate.
    const spawn = { x: ctx.playerSprite.x, y: ctx.playerSprite.y };
    return stageInPainting(
        { stage: ctx.stage, waypoint: () => spawn },
        held,
        { species: A.species, facing: still ? 'up-right' : 'right', at: still ? A.at : A.path, scale: A.scale },
        still ? 0 : 500,
    );
}

/** The scene, over the painting: Ampharos walks up, the lamp comes up on the painting, holds past the second bell, and stays lit as the painting lifts. */
export async function playSaltlightEpilogue(ctx: Act2LandingContext): Promise<void> {
    const say = linesFor(ctx);
    const L = ACT2_SALTLIGHT_EPILOGUE_LINES;
    const A = SALTLIGHT_EPILOGUE_STAGING.ampharos;
    const still = ctx.reducedMotion();
    const black = await overBackdrop(ctx.scene, 'saltlight-dusk', still ? 0 : 700);
    let ampharos: StageActor | null = null;
    let lamp: SaltlightLamp | null = null;
    try {
        ampharos = await stageAmpharos(ctx, black, still);
        // He came up the coast road on foot: he is still walking it as the box opens.
        let walkedUp: Promise<void> = Promise.resolve();
        if (ampharos && !still) {
            const walker = ampharos;
            walker.driver.playWalk('up-right');
            walkedUp = black.moveTo(walker.sprite, A.at, A.walkUpMs).then(() => {
                if (walker.sprite.active) walker.driver.setIdle('up-right');
            });
        }
        await ctx.say(say(L.open));
        await walkedUp;
        await ctx.say(say(L.why));
        await ctx.say(say(L.meet));
        // Two of them at the lamp: it comes up on the glass, brighter than it ever did alone.
        lamp = await lightSaltlightLamp(ctx.scene, black, still);
        if (!lamp) await black.flare(SALTLIGHT_LAMP, { peak: 0.6, inMs: still ? 0 : 900, holdMs: 600, outMs: still ? 0 : 600 });
        await ctx.say(say(L.lit));
        // The second bell, where it always went out: a dip, and this time the light holds.
        if (lamp) await lamp.holdThroughBell();
        else await black.flare(SALTLIGHT_LAMP, { peak: 0.55, inMs: still ? 0 : 300, holdMs: still ? 0 : 1200, outMs: still ? 0 : 1200 });
        await ctx.say(say(L.bell));
        await ctx.say(say(L.watch));
        await ctx.say(say(L.thanks));
        // Ampharos walks home in the dark with the light at his back, and it burns on as the painting lifts.
        if (ampharos?.sprite.active) {
            if (!still) ampharos.driver.playWalk('down-left');
            void black.moveTo(ampharos.sprite, A.home, still ? 0 : A.walkHomeMs, { alpha: 0 });
        }
        const [close, ...after] = L.close;
        await ctx.say(say([close]));
        await black.lift(still ? 0 : 900);
        lamp?.stop();
        // Looking up the coast, from the Landing.
        await ctx.say(say(after));
    } finally {
        lamp?.stop();
        black.destroy();
        if (ampharos) ctx.stage?.remove(ampharos);
        ctx.restoreCamera();
    }
}
