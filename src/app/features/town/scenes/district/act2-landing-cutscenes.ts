import type Phaser from 'phaser';
import type { CutsceneDirector } from '../../../../shared/lib/cutscene-stage/cutscene-director';
import type { CutsceneStage, StagePoint } from '../../../../shared/lib/cutscene-stage/cutscene-stage';
import type {
    StoryLine,
    StoryTextResult,
} from '../../../story/ui/dialog/story-text-dialog/story-text-dialog.component';
import type { StoryScript } from '../../../story/lib/story-script';
import { castLines, lightScene, sceneLine, type SceneCastMember, type SceneLine } from '../../../story/scenes/story-staging';
import { overBackdrop } from '../../../story/scenes/story-backdrops';

/**
 * Act 2 on the Landing (doc 68 §2.2, §2.3):
 *
 * - A2-0a "The sea sound": the first visit after Lugia, at dawn. Whiscash
 *   claims credit, Manaphy claims credit, and the Partner says the flat line.
 * - A2-1a "Saltlight": the lighthouse up the coast. The beat's home is the
 *   Landing, and since R85 the Landing hands it to Saltlight's own map
 *   (`SaltlightScene`, `saltlight-region-cutscenes.ts`), which tells it with
 *   these lines and sends the player back. `playSaltlight` is the telling
 *   over the `saltlight-dusk` painting (`story-backdrops.ts`) that the
 *   Landing falls back to while Saltlight's painting will not load: Lanturn
 *   lights the lamp at dusk, it goes out by the second bell, and the
 *   beasts' hook is a rainbow over Faraway.
 *
 * Whiscash and Manaphy are the Landing's own station NPCs (the pond pier,
 * the spring plinth); they are reacted over, never staged twice. Every
 * line is a key in `ACT2_LANDING_LINES` (the Script tab imports it).
 */

export const ACT2_LANDING_CAST = {
    whiscash: { species: 'Whiscash', dexNo: 340 },
    manaphy: { species: 'Manaphy', dexNo: 490 },
    lanturn: { species: 'Lanturn', dexNo: 171 },
    corsola: { species: 'Corsola', dexNo: 222 },
    wingull: { species: 'Wingull', dexNo: 278 },
} as const satisfies Record<string, SceneCastMember>;

export const ACT2_LANDING_DEX_NOS = Object.values(ACT2_LANDING_CAST).map(member => member.dexNo);

const whiscash = sceneLine('whiscash');
const manaphy = sceneLine('manaphy');
const lanturn = sceneLine('lanturn');
const corsola = sceneLine('corsola');
const wingull = sceneLine('wingull');
const partner = sceneLine('partner');
const hero = sceneLine('hero');
const narrator = sceneLine('narrator');

export const ACT2_LANDING_LINES = {
    seaSound: {
        open: [narrator('story.act2.sea.open.1')],
        credit: [
            whiscash('story.act2.sea.whiscash.1', 'Happy'),
            whiscash('story.act2.sea.whiscash.2'),
            manaphy('story.act2.sea.manaphy.1', 'Joyous'),
            whiscash('story.act2.sea.whiscash.3', 'Angry'),
            manaphy('story.act2.sea.manaphy.2', 'Happy'),
        ],
        flat: [partner('story.act2.sea.partner.1'), partner('story.act2.sea.partner.2', 'Happy')],
    },
    saltlight: {
        open: [narrator('story.act2.saltlight.open.1'), narrator('story.act2.saltlight.open.2')],
        lit: [
            lanturn('story.act2.saltlight.lanturn.1'),
            wingull('story.act2.saltlight.wingull.1', 'Happy'),
            corsola('story.act2.saltlight.corsola.1'),
        ],
        out: [
            narrator('story.act2.saltlight.out.1'),
            lanturn('story.act2.saltlight.lanturn.2', 'Sad'),
            hero('story.act2.saltlight.hero.1'),
            lanturn('story.act2.saltlight.lanturn.3'),
        ],
        hook: [
            lanturn('story.act2.saltlight.lanturn.4'),
            corsola('story.act2.saltlight.corsola.2', 'Surprised'),
            partner('story.act2.saltlight.partner.1', 'Determined'),
        ],
    },
} as const satisfies Record<string, Record<string, readonly SceneLine[]>>;

/** The lamp's light in the dark: the gold of an oil lamp, not the white of a flash. */
export const SALTLIGHT_LAMP = 0xffd27a;

export interface Act2LandingContext {
    scene: Phaser.Scene;
    director: CutsceneDirector;
    /** The district's story stage (`runStoryScene`): A2-4b stands its cast on it. */
    stage: CutsceneStage;
    script: StoryScript;
    speciesName(species: string): string;
    say(lines: (string | StoryLine)[]): Promise<StoryTextResult>;
    /** A station's live point ('pond' Whiscash, 'spring' Manaphy), null when absent. */
    stationAt(key: string): StagePoint | null;
    playerSprite: { x: number; y: number };
    reducedMotion(): boolean;
    restoreCamera(): void;
    /** The night's music (the festival); absent, the Landing's own plays on. */
    playNightTheme?(): void;
    /** Back to the Landing's music after `playNightTheme`. */
    restoreTheme?(): void;
    /** Fade the camera to black (`DistrictScene.fadeOut`); resolves when it is. */
    fadeOut?(ms: number): Promise<void>;
    /** Hide the walker while a staged hero stands in for it, and show it again. */
    setPlayerVisible?(visible: boolean): void;
    /** Turn a station's own keeper toward a point, or (null) back to its rest. */
    faceStation?(key: string, toward: StagePoint | null): void;
    /**
     * An overhead speech bubble over a body, at the chatter layer's readable
     * size, its words announced to a screen reader as `speaker: text`. Null
     * when none can be drawn; the caller destroys it.
     */
    bubbleOver?(body: Phaser.GameObjects.Sprite, text: string, speaker: string): { destroy(): void } | null;
}

function linesFor(ctx: Act2LandingContext): (table: readonly SceneLine[]) => StoryLine[] {
    return castLines(ctx.script, ACT2_LANDING_CAST, ctx.speciesName);
}

/** A2-0a: dawn on the Landing, the sea heard from here for the first time. */
export async function playSeaSound(ctx: Act2LandingContext): Promise<void> {
    const say = linesFor(ctx);
    const L = ACT2_LANDING_LINES.seaSound;
    const light = lightScene(ctx.scene, 'dawn');
    try {
        await ctx.say(say(L.open));
        const pond = ctx.stationAt('pond');
        const spring = ctx.stationAt('spring');
        if (pond) await ctx.director.emote(pond, '♪', 700);
        await ctx.say(say(L.credit.slice(0, 2)));
        if (spring) await ctx.director.emote(spring, '!', 700);
        await ctx.say(say(L.credit.slice(2)));
        await ctx.director.wait(400);
        await ctx.say(say(L.flat));
    } finally {
        light.destroy();
        ctx.restoreCamera();
    }
}

/** A2-1a: Saltlight, told from the Landing over the `saltlight-dusk` painting (the fallback to `playSaltlightOnMap`). */
export async function playSaltlight(ctx: Act2LandingContext): Promise<void> {
    const say = linesFor(ctx);
    const L = ACT2_LANDING_LINES.saltlight;
    const black = await overBackdrop(ctx.scene, 'saltlight-dusk', ctx.reducedMotion() ? 0 : 700);
    try {
        await ctx.say(say(L.open));
        // The lamp comes up at dusk, sweeps once…
        const still = ctx.reducedMotion();
        await black.flare(SALTLIGHT_LAMP, { peak: 0.5, inMs: still ? 0 : 900, holdMs: 600, outMs: still ? 0 : 900 });
        await ctx.say(say(L.lit));
        // …and gutters out by the second bell.
        await black.flare(SALTLIGHT_LAMP, { peak: 0.2, inMs: still ? 0 : 300, outMs: still ? 0 : 1400 });
        await ctx.say(say(L.out));
        await ctx.say(say(L.hook));
        await black.lift(ctx.reducedMotion() ? 0 : 700);
    } finally {
        black.destroy();
        ctx.restoreCamera();
    }
}
