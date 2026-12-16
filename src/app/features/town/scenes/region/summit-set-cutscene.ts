// stage-audit: features/town/scenes/region/summit-set-cutscene.spec.ts
import type Phaser from 'phaser';
import type { CutsceneAnimationDecl, StageActor, StagePoint } from '../../../../shared/lib/cutscene-stage/cutscene-stage';
import { CUTSCENE_WALK_ANIMATIONS, SPRITE_STILL_ANIMATIONS } from '../../../../shared/config/sprite-animation-sets';
import { spriteVariantFor } from '../../../../shared/lib/sprites/sprite-variant';
import { bounded, fadeCameraOut } from '../../../../core/scenes/base/camera-fade';
import { CAMERA_FADE_EVENTS } from '../../../../core/scenes/base/camera-fade-events';
import { DISTRICT_DEPTHS } from '../../../../core/scenes/district-kit/district-plumbing';
import type { StoryScript } from '../../../story/lib/story-script';
import { castLines, lightScene, type SceneLine } from '../../../story/scenes/story-staging';
import { backdropTextureKey, loadStoryBackdrop, loadStoryProp, storyPropTextureKey } from '../../../story/scenes/story-backdrops';
import { ACT3_SQUARE_CAST, ACT3_SQUARE_LINES, askRefusal, type RefusalAnswer, type WellReply } from '../hub-world/act3-square-cutscenes';
import { cueLines } from '../hub-world/line-cues';
import {
    framing,
    mapLamp,
    markFrom,
    regionStoryKit,
    walkMs,
    type MapLamp,
    type MarkOffset,
    type RegionStoryContext,
    type RegionStoryKit,
} from './region-story-staging';

/**
 * A3-2a "The Hour Before", told on the Temporal Tower summit set (R85, doc 70
 * §14 item 4: "a lit doorway prop over the arena, through which a still
 * painting of the Partner's town at dusk is seen"). The square hands it over
 * with what the hero said at the well (`region-story-handoff.ts`);
 * `TemporalSummitScene` plays it on arrival, saves the refusal, records the
 * beat and sends the player back to the square. The lines, the
 * Partner-voiced choice and the score's cues are the square's
 * (`ACT3_SQUARE_LINES.offer`, `askRefusal`, `story-score.config.ts`), so
 * the story browser's Script tab still reads them there; `playHourBefore` is
 * what the square tells over the `door-of-dusk` painting while the set's
 * painting will not load.
 *
 * At dusk, the map graded (`lightScene`): the door of dusk (`Door_Dusk.None`)
 * stands on the clock face in the middle of the summit (the map's `door`
 * point), Dialga beside it on the clock's rim. The pair come up the stair to
 * their marks before it, and Palkia fades in on the rim's other side on the
 * opening line (a fade until a title animation exists, #6494). When the door
 * opens its light comes up above the grade (`mapLamp`), and the Partner's
 * town at dusk (`partner-town-dusk`) fades up with it, seen through the
 * door's opening and only there (`doorwayView`). Dialga lets the pair step
 * through into the held hour: they walk to the door and fade into its light
 * while the Partner shows the hero Evensong, and come back out on the last
 * line. In the silence the Partner walks up to the threshold for the
 * refusal, pushes the door shut (its light goes out, the town with it), and
 * at the end walks past the hero down the stair. The scene ends on a fade
 * that the set holds while it sends the player home.
 *
 * Under reduced motion nobody walks or fades and nothing pans: bodies are
 * placed on their marks, alphas set, the camera cuts. A body whose sprite
 * will not load is left out; its lines still play. Without the door's art no
 * door stands and no town shows (the town is only ever seen through it);
 * without the town's painting the door is lit and empty. Either way every
 * line plays.
 */

/** The set's points the scene stands its cast on (`set-temporal-summit.json`'s Stations layer). */
export type SummitSetAnchor = 'spawn' | 'door' | 'dialga' | 'palkia' | 'hero' | 'partner';

/**
 * The door's art, `objects/Door_Dusk.None.png` (`STORY_PROPS.doorDusk`), in
 * its own pixels: its size, and the opening inside the frame (the pale panel,
 * x 10–23 and y 19–45). It stands with its foot on the `door` point.
 */
export const DOOR_DUSK_ART = {
    width: 34,
    height: 51,
    opening: { x: 10, y: 19, width: 14, height: 27 },
} as const;

/** A rectangle in world px. */
export interface WorldRect {
    x: number;
    y: number;
    width: number;
    height: number;
}

/**
 * The pair's marks and the scene's numbers, held to the set's floor by
 * `summit-set-cutscene.spec.ts` (all but `stairs`, which is where the Partner
 * leaves to):
 *
 * - `arrive`, from the top of the stair (`spawn`): side by side, coming up.
 * - `threshold`, from the door: the pair before it as they step through.
 * - `refuse`, from the door: the Partner alone on the threshold for the refusal.
 * - `stairs`, from `spawn`: down the stair, out of the Partner's way off the set.
 * - `town`: the point of the town's painting (its own px) seen in the middle
 *   of the opening, and the painting's scale there: the tower of Chimecho
 *   over the rooftops.
 * - `dusk`, `light`, `shutMs`: the door's amber (`playHourBefore`'s flare),
 *   how bright and how fast its light comes, and how fast it goes out.
 */
export const SUMMIT_SET_STAGING = {
    arrive: { hero: { dx: -10, dy: 0 }, partner: { dx: 10, dy: 0 } },
    threshold: { hero: { dx: -8, dy: 16 }, partner: { dx: 8, dy: 16 } },
    refuse: { partner: { dx: 0, dy: 14 } },
    stairs: { dx: 0, dy: 60 },
    town: { focus: { x: 222, y: 62 }, scale: 0.5 },
    dusk: 0xffb35c,
    light: { peak: 0.45, inMs: 900 },
    shutMs: 600,
    palkiaInMs: 700,
    stepMs: 600,
    silenceMs: 4000,
    stillSilenceMs: 1500,
    leaveMs: 2200,
} as const;

/** The marks above, as the map's offsets (`markFrom`). */
export const SUMMIT_SET_MARKS: {
    arrive: Record<'hero' | 'partner', MarkOffset>;
    threshold: Record<'hero' | 'partner', MarkOffset>;
    refuse: Record<'partner', MarkOffset>;
    stairs: MarkOffset;
} = SUMMIT_SET_STAGING;

/** The door's opening on the map: where the town shows and the light comes from, given the door's foot. */
export function doorOpening(door: StagePoint): WorldRect {
    const { width, height, opening } = DOOR_DUSK_ART;
    return { x: door.x - width / 2 + opening.x, y: door.y - height + opening.y, width: opening.width, height: opening.height };
}

/**
 * How the town's painting sits in the door (`setOrigin(0, 0)`, `setScale`,
 * `setCrop`): its top-left corner in world px, its scale, and the crop, in
 * the painting's own px, that lands exactly on the opening with `focus` in
 * the middle. The crop is held inside the painting, so near an edge less of
 * it shows, never more than the opening.
 */
export function doorwayView(
    opening: WorldRect,
    painting: { width: number; height: number },
    focus: StagePoint,
    scale: number,
): { x: number; y: number; scale: number; crop: WorldRect } {
    const x = opening.x + opening.width / 2 - focus.x * scale;
    const y = opening.y + opening.height / 2 - focus.y * scale;
    const left = Math.max(0, (opening.x - x) / scale);
    const top = Math.max(0, (opening.y - y) / scale);
    const right = Math.min(painting.width, (opening.x + opening.width - x) / scale);
    const bottom = Math.min(painting.height, (opening.y + opening.height - y) / scale);
    return { x, y, scale, crop: { x: left, y: top, width: Math.max(0, right - left), height: Math.max(0, bottom - top) } };
}

/** The cast the set stands besides the pair, for the portraits the region warms. */
export const SUMMIT_SET_DEX_NOS: readonly number[] = [ACT3_SQUARE_CAST.dialga.dexNo, ACT3_SQUARE_CAST.palkia.dexNo];

/** What the scene loads before its first beat: the pair walk; the guardians stand (Idle). */
export function summitSetAnimations(script: StoryScript): CutsceneAnimationDecl {
    return [
        { species: script.cast.hero.species, animations: CUTSCENE_WALK_ANIMATIONS },
        { species: script.cast.partner.species, animations: CUTSCENE_WALK_ANIMATIONS },
        { species: ACT3_SQUARE_CAST.dialga.species, animations: SPRITE_STILL_ANIMATIONS },
        { species: ACT3_SQUARE_CAST.palkia.species, animations: SPRITE_STILL_ANIMATIONS },
    ];
}

/** The town's painting, `partner-town-dusk`: a story backdrop, 320×180 as every one of them is (`story-backdrops.ts`). */
const TOWN_PAINTING = { width: 320, height: 180 } as const;

/** Depths on the set: the door on the clock face, under everyone standing; the town on the door. */
const DOOR_DEPTH = DISTRICT_DEPTHS.prop;
const TOWN_DEPTH = DISTRICT_DEPTHS.prop + 0.5;

/** The door of dusk on the map, its opening, and the town in it, each null where its art will not load. */
interface SummitDoor {
    door: Phaser.GameObjects.Image | null;
    town: Phaser.GameObjects.Image | null;
    opening: WorldRect | null;
}

/** Stand the door at `at` and the town in its opening (hidden until the door's light comes). */
async function standDoor(scene: Phaser.Scene, at: StagePoint | null): Promise<SummitDoor> {
    if (!at) return { door: null, town: null, opening: null };
    const opening = doorOpening(at);
    const [doorArt, townArt] = await Promise.all([loadStoryProp(scene, 'doorDusk'), loadStoryBackdrop(scene, 'partner-town-dusk')]);
    if (!doorArt) return { door: null, town: null, opening };
    const door = scene.add.image(at.x, at.y, storyPropTextureKey('doorDusk')).setOrigin(0.5, 1).setDepth(DOOR_DEPTH);
    if (!townArt) return { door, town: null, opening };
    const { focus, scale } = SUMMIT_SET_STAGING.town;
    const view = doorwayView(opening, TOWN_PAINTING, focus, scale);
    const town = scene.add
        .image(view.x, view.y, backdropTextureKey('partner-town-dusk'))
        .setOrigin(0, 0)
        .setScale(view.scale)
        .setCrop(view.crop.x, view.crop.y, view.crop.width, view.crop.height)
        .setDepth(TOWN_DEPTH)
        .setAlpha(0);
    return { door, town, opening };
}

/**
 * A3-2a on the summit set. Resolves with the refusal (a box closed without
 * an answer is `door`, as on the square) once told to its last line, the
 * camera faded to black for the way home; throws whatever a beat threw.
 * Strikes its set in `finally` either way (the cast, the door and its town,
 * the light, the grade), and the walker stands where the hero stood.
 */
export async function playHourBeforeOnSet(ctx: RegionStoryContext, opts: { wellReply: WellReply | null }): Promise<RefusalAnswer> {
    const say = castLines(ctx.script, ACT3_SQUARE_CAST, ctx.speciesName);
    const L = ACT3_SQUARE_LINES.offer;
    const S = SUMMIT_SET_STAGING;
    const C = ACT3_SQUARE_CAST;
    const kit = regionStoryKit(ctx);
    const { still } = kit;
    const scene = ctx.scene;
    const camera = scene.cameras.main;
    const anchor = (name: SummitSetAnchor) => ctx.anchor(name);
    const spawn = anchor('spawn');
    const doorAt = anchor('door');
    const dialgaAt = anchor('dialga');
    const palkiaAt = anchor('palkia');
    const heroMark = anchor('hero');
    const partnerMark = anchor('partner');
    const fade = async (actor: StageActor | null, alpha: number, ms: number): Promise<void> => {
        if (!actor) return;
        if (still) actor.setAlpha(alpha);
        else await bounded(actor.fadeTo(alpha, ms));
    };
    let light: { destroy(): void } | null = null;
    let lamp: MapLamp | null = null;
    let set: SummitDoor = { door: null, town: null, opening: null };
    let hero: StageActor | null = null;
    const townTo = (alpha: number, ms: number): void => {
        const town = set.town;
        if (!town) return;
        scene.tweens.killTweensOf(town);
        if (still || ms <= 0) town.setAlpha(alpha);
        else scene.tweens.add({ targets: town, alpha, duration: ms, ease: 'Sine.easeInOut' });
    };

    try {
        await bounded(ctx.stage.ensureLoaded(summitSetAnimations(ctx.script)));
        light = lightScene(scene, 'dusk', { reducedMotion: still });
        set = await standDoor(scene, doorAt);
        const glowAt = set.opening ? { x: set.opening.x + set.opening.width / 2, y: set.opening.y + set.opening.height / 2 } : null;
        lamp = glowAt ? mapLamp(scene, ctx.director, glowAt, S.dusk, still) : null;
        const { hero: heroMember, partner: partnerMember } = ctx.script.cast;
        const [heroActor, partner, dialga, palkia] = await Promise.all([
            spawn ? kit.stand(heroMember.species, markFrom(spawn, S.arrive.hero), { facing: 'up', footing: 'ground', variant: spriteVariantFor(heroMember) }) : null,
            spawn ? kit.stand(partnerMember.species, markFrom(spawn, S.arrive.partner), { facing: 'up', footing: 'ground', variant: spriteVariantFor(partnerMember) }) : null,
            dialgaAt ? kit.stand(C.dialga.species, dialgaAt, { facing: 'right', footing: 'ground' }) : null,
            palkiaAt ? kit.stand(C.palkia.species, palkiaAt, { facing: 'left', footing: 'ground' }) : null,
        ]);
        hero = heroActor;
        // Palkia is not there yet: it arrives on the opening line.
        palkia?.setAlpha(0);
        ctx.setPlayerVisible(false);
        const emote = (actor: StageActor | null, glyph: string, ms = 700) => {
            if (actor) void bounded(ctx.director.emote(actor.sprite, glyph, ms));
        };
        const toward = (actor: StageActor | null, at: StagePoint | null | undefined) => {
            if (actor && at) actor.faceToward(at);
        };

        // Up the stair to the clock face, the summit in view.
        const summit = [doorAt, dialgaAt, palkiaAt, heroMark, partnerMark].filter((at): at is StagePoint => at !== null);
        const walk = heroMark && hero ? walkMs(hero.position, heroMark, 900) : 900;
        await bounded(Promise.all([
            summit.length > 0 ? kit.look(framing(summit), walk) : Promise.resolve(),
            heroMark ? kit.move(hero, heroMark) : Promise.resolve(),
            partnerMark ? kit.move(partner, partnerMark) : Promise.resolve(),
        ]));
        hero?.face('up');
        partner?.face('up');

        // "Then the air folds, and Palkia is there too": a fade, until a title animation exists (#6494).
        await ctx.say(cueLines(say(L.open), { 0: () => void fade(palkia, 1, S.palkiaInMs) }));
        // Each turns to the pair to say what the quarrel is about.
        await ctx.say(
            cueLines(say(L.quarrel), {
                0: () => emote(dialga, '💢'),
                3: () => emote(palkia, '♪'),
                4: () => toward(dialga, hero?.position ?? partner?.position),
                5: () => toward(palkia, partner?.position ?? hero?.position),
            }),
        );
        // The Partner speaks up, and knows the lane; the town is named, and how it went.
        await ctx.say(
            cueLines(say(L.lane), {
                0: () => emote(partner, '!', 600),
                2: () => {
                    toward(palkia, partner?.position);
                    toward(dialga, partner?.position);
                },
                4: () => emote(partner, '…'),
                10: () => partner?.face('down'),
            }),
        );
        // "(turning to you)": the Partner, to the hero, on what the hero would get back.
        await ctx.say(
            cueLines(say(L.offer), {
                1: () => toward(partner, hero?.position),
                7: () => {
                    toward(partner, hero?.position);
                    emote(partner, '…');
                },
            }),
        );

        // The door of dusk opens: its light comes up, and the town with it, seen
        // through it. The tower plays the evening song (the score's cue); the
        // guardians and the pair turn to it.
        ctx.playScoreCue?.();
        for (const actor of [dialga, palkia, hero, partner]) toward(actor, doorAt);
        const [opened, song] = L.door;
        townTo(1, S.light.inMs);
        await Promise.all([lamp?.flare({ peak: S.light.peak, inMs: still ? 0 : S.light.inMs }) ?? Promise.resolve(), ctx.say(say([opened]))]);

        // The visit: Dialga lets the pair step through into the held hour.
        await stepThrough(ctx, { hero, partner, dialga, doorAt, marks: { hero: heroMark, partner: partnerMark } }, fade, kit);
        await ctx.say(say([song]));

        // A long silence: four seconds, no box (doc 70 A3-2a). The Partner walks up to the door in it.
        const refuseAt = doorAt ? markFrom(doorAt, S.refuse.partner) : null;
        await Promise.all([
            bounded(ctx.director.wait(still ? S.stillSilenceMs : S.silenceMs)),
            refuseAt ? kit.move(partner, refuseAt) : Promise.resolve(),
        ]);
        partner?.face('up');
        await ctx.say(say(L.threshold));
        const answer = await askRefusal(ctx, opts.wellReply);

        // "The song stops in the middle of a phrase." The Partner pushes the door
        // shut: its light goes out, and the town with it.
        ctx.stopMusic?.(250);
        await ctx.say(
            cueLines(say(L.shut), {
                0: () => {
                    townTo(0, S.shutMs);
                    void lamp?.flare({ peak: 0, inMs: still ? 0 : S.shutMs });
                },
            }),
        );
        // The glow goes back to being two halves: the two face each other again,
        // and the scene's own track comes back under them.
        toward(dialga, palkia?.position ?? palkiaAt);
        toward(palkia, dialga?.position ?? dialgaAt);
        partner?.face('down');
        ctx.playScoreOpening?.();
        await ctx.say(say(L.hold));

        // "walks past you to the stairs without a word. You follow."
        const stairs = spawn ? markFrom(spawn, S.stairs) : null;
        const leaving: Promise<unknown> = stairs && partner
            ? Promise.all([kit.move(partner, stairs), fade(partner, 0, S.leaveMs)])
            : Promise.resolve();
        hero?.face('down');
        await ctx.say(say(L.close));
        await bounded(leaving);

        await bounded(fadeCameraOut(camera, 700, CAMERA_FADE_EVENTS));
        return answer;
    } finally {
        const standAt = hero?.position;
        kit.strike();
        lamp?.destroy();
        for (const image of [set.town, set.door]) {
            if (!image) continue;
            scene.tweens.killTweensOf(image);
            image.destroy();
        }
        light?.destroy();
        if (standAt) ctx.standPlayer(standAt, 'down');
        ctx.setPlayerVisible(true);
        ctx.restoreCamera();
    }
}

/**
 * The visit (`ACT3_SQUARE_LINES.offer.visit`): on Dialga's invitation the pair
 * walk up to the door and fade into its light; the camera rests on the door,
 * the town in it, while the Partner shows the hero Evensong; on the last line
 * ("You step back through the door onto the summit") they come back out and
 * return to their marks. With no door point the lines play where everyone
 * stands.
 */
async function stepThrough(
    ctx: RegionStoryContext,
    cast: {
        hero: StageActor | null;
        partner: StageActor | null;
        dialga: StageActor | null;
        doorAt: StagePoint | null;
        marks: { hero: StagePoint | null; partner: StagePoint | null };
    },
    fade: (actor: StageActor | null, alpha: number, ms: number) => Promise<void>,
    kit: RegionStoryKit,
): Promise<void> {
    const say = castLines(ctx.script, ACT3_SQUARE_CAST, ctx.speciesName);
    const S = SUMMIT_SET_STAGING;
    const lines: readonly SceneLine[] = ACT3_SQUARE_LINES.offer.visit;
    const { hero, partner, dialga, doorAt, marks } = cast;
    await ctx.say(cueLines(say(lines.slice(0, 1)), { 0: () => dialga && hero && dialga.faceToward(hero.position) }));
    if (doorAt) {
        const heroIn = markFrom(doorAt, S.threshold.hero);
        const partnerIn = markFrom(doorAt, S.threshold.partner);
        await bounded(Promise.all([kit.look(doorAt, 700), kit.move(hero, heroIn), kit.move(partner, partnerIn)]));
        hero?.face('up');
        partner?.face('up');
        await Promise.all([fade(hero, 0, S.stepMs), fade(partner, 0, S.stepMs)]);
    }
    await ctx.say(say(lines.slice(1, -1)));
    await ctx.say(
        cueLines(say(lines.slice(-1)), {
            0: () => {
                void fade(hero, 1, S.stepMs);
                void fade(partner, 1, S.stepMs);
            },
        }),
    );
    if (!doorAt) return;
    // Back to their marks, the summit in view again.
    const view = [doorAt, marks.hero, marks.partner].filter((at): at is StagePoint => at !== null);
    await bounded(Promise.all([
        kit.look(framing(view), 700),
        marks.hero ? kit.move(hero, marks.hero) : Promise.resolve(),
        marks.partner ? kit.move(partner, marks.partner) : Promise.resolve(),
    ]));
    hero?.face('up');
    partner?.face('up');
    // Fully back, whatever a fade left them at.
    hero?.setAlpha(1);
    partner?.setAlpha(1);
}
