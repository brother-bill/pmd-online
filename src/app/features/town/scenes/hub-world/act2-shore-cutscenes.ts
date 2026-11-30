// stage-audit: features/town/scenes/hub-world/two-weathers-cutscene.spec.ts
import type Phaser from 'phaser';
import type { StoryLine } from '../../../story/ui/dialog/story-text-dialog/story-text-dialog.component';
import type { SquareWeather } from '../../../story/lib/square-weather';
import type { Direction8 } from '../../../../shared/types/grid';
import type { SpriteVariant } from '../../../../shared/lib/sprites/sprite-variant';
import { stageDirection, type CutsceneAnimationDecl, type StageActor, type StagePoint } from '../../../../shared/lib/cutscene-stage/cutscene-stage';
import { playOneShot } from '../../../../shared/lib/cutscene-stage/one-shot';
import { CUTSCENE_WALK_ANIMATIONS, SPRITE_STILL_ANIMATIONS } from '../../../../shared/config/sprite-animation-sets';
import { spriteVariantFor } from '../../../../shared/lib/sprites/sprite-variant';
import type { StoryScript } from '../../../story/lib/story-script';
import { bounded } from '../../../../core/scenes/base/camera-fade';
import { castLines, sceneLine, type BackdropPoint, type HeldBlack, type SceneCastMember, type SceneLine } from '../../../story/scenes/story-staging';
import { BACKDROP_LOAD_TIMEOUT_MS, overBackdrop, placeStoryActor } from '../../../story/scenes/story-backdrops';
import { BACKDROP_UNDER_CAST_DEPTH } from '../../../story/scenes/story-staging';
import { legendRingFrame, playLegendRings, type LegendRingLook } from '../../../../shared/lib/cutscene-stage/legend-rings';
import { SQUARE_REASK_MARKS, type Act2SquareContext } from './act2-square-cutscenes';
import { SILHOUETTE_TINT } from '../../../../shared/lib/cutscene-stage/silhouette';

/**
 * Act 2's Movement 3 in the square (doc 68 §2.5):
 *
 * - A2-3a "Two weathers": the square's weather alternates by game day
 *   (`square-weather.ts`; the square mounts it on every entry). The scene
 *   is the first entry after Movement 3 opens: the town complains, a
 *   Wingull flies in from the sea with a note from Saltlight, and the
 *   Partner points at both ends of the shore.
 * - A2-3d "The Clash": after Kyogre and Groudon, at the Sealed Coast at
 *   dusk. There is no Sealed Coast map, and the title screen's legendaries
 *   are a pre-rendered film, so it is told over the coast's painting with
 *   the three's own PMD sprites pinned on it (Kyogre in the surf, Groudon
 *   on the rocks, Rayquaza coming down the light; art pass 2) and the
 *   weather flaring over them. Each plays its title-film set piece on the
 *   painting (owner R12, `legend-rings.ts`): Kyogre's surge and Groudon's
 *   heat as the weathers clash, again on the thunder and the earthquake,
 *   and Rayquaza's storm as it lands (`CLASH_RINGS`). Without the painting
 *   it is plain black, with no rings.
 *
 * Every line is a key in `ACT2_SHORE_LINES` (the Script tab imports it).
 */

export const ACT2_SHORE_CAST = {
    kecleon: { species: 'Kecleon', dexNo: 352 },
    persian: { species: 'Persian', dexNo: 53 },
    kyogre: { species: 'Kyogre', dexNo: 382 },
    groudon: { species: 'Groudon', dexNo: 383 },
    rayquaza: { species: 'Rayquaza', dexNo: 384 },
} as const satisfies Record<string, SceneCastMember>;

export const ACT2_SHORE_DEX_NOS = Object.values(ACT2_SHORE_CAST).map(member => member.dexNo);

const kecleon = sceneLine('kecleon');
const persian = sceneLine('persian');
const kyogre = sceneLine('kyogre');
const groudon = sceneLine('groudon');
const rayquaza = sceneLine('rayquaza');
const partner = sceneLine('partner');
const hero = sceneLine('hero');
const narrator = sceneLine('narrator');

export const ACT2_SHORE_LINES = {
    weathers: {
        rain: [narrator('story.act2.weathers.rain.1')],
        sun: [narrator('story.act2.weathers.sun.1')],
        town: [
            kecleon('story.act2.weathers.kecleon.1', 'Angry'),
            persian('story.act2.weathers.persian.1'),
        ],
        note: [narrator('story.act2.weathers.note.1'), narrator('story.act2.weathers.note.2')],
        close: [
            partner('story.act2.weathers.partner.1', 'Worried'),
            hero('story.act2.weathers.hero.1'),
            partner('story.act2.weathers.partner.2', 'Happy'),
        ],
    },
    clash: {
        open: [narrator('story.act2.clash.open.1')],
        fight: [
            kyogre('story.act2.clash.kyogre.1', 'Angry'),
            groudon('story.act2.clash.groudon.1', 'Angry'),
            narrator('story.act2.clash.fight.1'),
        ],
        silence: [narrator('story.act2.clash.silence.1')],
        sky: [
            rayquaza('story.act2.clash.rayquaza.1', 'Angry'),
            rayquaza('story.act2.clash.rayquaza.2', 'Angry'),
            groudon('story.act2.clash.groudon.2', 'Sad'),
            kyogre('story.act2.clash.kyogre.2', 'Sad'),
            rayquaza('story.act2.clash.rayquaza.3', 'Angry'),
            rayquaza('story.act2.clash.rayquaza.4'),
            rayquaza('story.act2.clash.rayquaza.5'),
        ],
        apart: [narrator('story.act2.clash.apart.1'), narrator('story.act2.clash.apart.2')],
        close: [
            partner('story.act2.clash.partner.1', 'Surprised'),
            hero('story.act2.clash.hero.1'),
            partner('story.act2.clash.partner.2', 'Determined'),
        ],
    },
} as const satisfies Record<string, Record<string, readonly SceneLine[]>>;

/** The weathers' colours in the dark: the sea's storm, the land's heat, the sky's green. */
export const CLASH_LIGHT = { rain: 0x4a7dff, sun: 0xff8a3a, sky: 0x5cff9a } as const;

function linesFor(ctx: Act2SquareContext): (table: readonly SceneLine[]) => StoryLine[] {
    return castLines(ctx.script, ACT2_SHORE_CAST, ctx.speciesName);
}

/**
 * A2-3a's marks, from the walker (map px). The Partner stands beside the
 * hero, where a square re-ask puts it (`SQUARE_REASK_MARKS`). The Wingull
 * comes from the sea, which is south of the square (the Landing, and
 * Saltlight past it): from past the bottom of the view, `fromDx` to the
 * east of where it lands, and it lands `land` from the walker, a step south
 * of the pair and between them. The camera follows the walker, so that is
 * the middle of the screen; but where the camera is held by the map's edge
 * (the walker just in from the south road), that step would put it under
 * the story box, so it lands no lower than `clearShare` of the way down the
 * view, which the box (the bottom fifth of the screen at every aspect
 * ratio: the game is always 1080 tall) never reaches. It goes back the way
 * it came, `leaveDx` to the west. `offViewPx` is how far past the view's
 * edge it starts and ends; `viewHalfPx` stands in for half the view's
 * height when the camera cannot say.
 */
export const TWO_WEATHERS_MARKS = {
    partner: SQUARE_REASK_MARKS.partner,
    land: { x: 12, y: 30 },
    fromDx: 150,
    leaveDx: -150,
    clearShare: 0.7,
    offViewPx: 48,
    viewHalfPx: 200,
    /** World px a second: a gull's glide, not a walk. */
    flightPxPerSec: 170,
} as const;

/** The messenger. Not a speaker: it delivers and goes. */
export const SALTLIGHT_WINGULL = { species: 'Wingull', dexNo: 278 } as const;

/**
 * Wingull's sheet on the CDN (`sprites/0278/manifest.json`, read
 * 2026-11-29): Attack, Charge, Double, Hop, Hover, Hurt, Idle, QuickStrike,
 * Rotate, Shoot, Sleep, Swing, Walk. It flies on Walk (the sheet's flap),
 * lands with Hop, and stands on Idle. There is no Shake, so the shake off
 * the rain is a few pixels of the sprite side to side
 * (`TWO_WEATHERS_SHAKE`), not an animation the sheet does not have.
 */
export const WINGULL_MESSENGER_ANIMATIONS: readonly string[] = ['Idle', 'Walk', 'Hop'];

/** The landing hop (a one-shot, `playOneShot`): at most this long. */
export const TWO_WEATHERS_HOP = { name: 'Hop', maxMs: 700 } as const;

/** The shake off the rain: `swings` there-and-backs of `px`, `ms` each way. */
export const TWO_WEATHERS_SHAKE = { px: 1.5, swings: 4, ms: 45 } as const;

/** What A2-3a loads before it plays (the hub passes it to `playAct2Square`). */
export function twoWeathersAnimations(script: StoryScript): CutsceneAnimationDecl {
    return [
        { species: SALTLIGHT_WINGULL.species, animations: WINGULL_MESSENGER_ANIMATIONS },
        { species: script.cast.partner.species, animations: SPRITE_STILL_ANIMATIONS },
    ];
}

/** `walker + mark`. */
function fromWalker(walker: StagePoint, mark: StagePoint): StagePoint {
    return { x: walker.x + mark.x, y: walker.y + mark.y };
}

/** The camera's view in world px, or null when the camera cannot say (a spec's). */
function cameraView(ctx: Pick<Act2SquareContext, 'scene'>): { y: number; height: number } | null {
    const view = ctx.scene.cameras?.main?.worldView as { y?: unknown; height?: unknown } | undefined;
    const y = view?.y;
    const height = view?.height;
    return typeof y === 'number' && typeof height === 'number' && Number.isFinite(y) && height > 0 ? { y, height } : null;
}

/**
 * Where the Wingull lands: `TWO_WEATHERS_MARKS.land` from the walker, raised
 * to `clearShare` of the view when the view would put it under the box.
 */
export function twoWeathersLanding(ctx: Pick<Act2SquareContext, 'scene'>, walker: StagePoint): StagePoint {
    const M = TWO_WEATHERS_MARKS;
    const land = fromWalker(walker, M.land);
    const view = cameraView(ctx);
    return view ? { x: land.x, y: Math.min(land.y, view.y + view.height * M.clearShare) } : land;
}

/**
 * Where the Wingull is out over the sea, `dx` east of where it lands: past
 * the bottom of the camera's view (the stage holds it to the map's own
 * edge, where it is still faded out).
 */
function overTheSea(ctx: Pick<Act2SquareContext, 'scene'>, land: StagePoint, walker: StagePoint, dx: number): StagePoint {
    const M = TWO_WEATHERS_MARKS;
    const view = cameraView(ctx);
    const bottom = view ? view.y + view.height : walker.y + M.viewHalfPx;
    return { x: land.x + dx, y: Math.max(bottom, land.y) + M.offViewPx };
}

/** A few pixels side to side and back where it stands: a bird shaking off the rain. */
function shakeOff(ctx: Pick<Act2SquareContext, 'scene'>, actor: StageActor): Promise<void> {
    const S = TWO_WEATHERS_SHAKE;
    // A scene without tweens (a spec's) skips the shake.
    const tweens = ctx.scene.tweens as Phaser.Scene['tweens'] | undefined;
    if (!tweens || !actor.sprite.active) return Promise.resolve();
    const x = actor.sprite.x;
    return bounded(
        new Promise<void>(resolve => {
            tweens.add({
                targets: actor.sprite,
                x: x + S.px,
                duration: S.ms,
                yoyo: true,
                repeat: S.swings - 1,
                onComplete: () => resolve(),
                onStop: () => resolve(),
            });
        }),
    ).then(() => {
        if (actor.sprite.active) actor.sprite.x = x;
    });
}

/**
 * A2-3a: the first square entry of Movement 3. The square already wears
 * today's weather (mounted by the square itself); the scene adds the town's
 * complaints and the note from Saltlight, which the player sees arrive
 * (owner playtest 2026-11-29: "the narrator says a Wingull from Saltlight
 * came, but it's not animated anywhere").
 *
 * The Partner stands beside the hero from the first line (it speaks the
 * close). On the shop's '!' the pair look at the shop. Then the Wingull
 * flies in from the sea, low through the weather, lands a step south of the
 * pair with a hop and shakes itself off, and the pair turn to it; the
 * narrator says the rest (soaked and sunburned, the note), and Lanturn's
 * note is read. The Wingull goes back out to sea before the pair talk, the
 * two turned to each other, and the Partner squints up at the sky for its
 * last line. Reduced motion: no flight, hop or shake; the Wingull is simply
 * there, and simply gone. A sprite that does not load leaves its lines to
 * play alone. Everyone staged is struck at the end, however it ends.
 */
export async function playTwoWeathers(ctx: Act2SquareContext, weather: SquareWeather): Promise<void> {
    const { stage, director, script } = ctx;
    const say = linesFor(ctx);
    const L = ACT2_SHORE_LINES.weathers;
    const M = TWO_WEATHERS_MARKS;
    const still = ctx.reducedMotion();
    const walker = { x: ctx.playerSprite.x, y: ctx.playerSprite.y };
    const cast: StageActor[] = [];
    const keep = (actor: StageActor | null) => {
        if (actor) cast.push(actor);
        return actor;
    };
    // The pair, turned to a point together (the walker through the hub's own turn).
    const pairFace = (partner: StageActor | null, at: StagePoint) => {
        partner?.faceToward(at);
        ctx.facePlayer?.(stageDirection(at.x - walker.x, at.y - walker.y));
    };
    try {
        await stage.ensureLoaded(twoWeathersAnimations(script));
        const member = script.cast.partner;
        const partner = keep(
            await stage.spawn(member.species, fromWalker(walker, M.partner), { facing: 'down', depth: 40, variant: spriteVariantFor(member) }),
        );
        await ctx.say(say(weather === 'sun' ? L.sun : L.rain));
        const shop = ctx.npcAt('shop');
        if (shop) {
            pairFace(partner, shop);
            await director.emote(shop, '!', 600);
        }
        await ctx.say(say(L.town));

        // In from the sea, low through the weather, to land in front of the pair.
        const land = twoWeathersLanding(ctx, walker);
        const from = overTheSea(ctx, land, walker, M.fromDx);
        const wingull = keep(
            await stage.spawn(SALTLIGHT_WINGULL.species, still ? land : from, {
                facing: stageDirection(land.x - from.x, land.y - from.y),
                depth: 42,
                footing: 'air',
            }),
        );
        if (wingull) {
            if (!still) {
                wingull.setAlpha(0);
                await Promise.all([wingull.fadeTo(1, 300), wingull.walkTo(land, M.flightPxPerSec)]);
            }
            pairFace(partner, wingull.position);
            wingull.faceToward(walker);
            if (!still) {
                await bounded(playOneShot(wingull.driver, { ...TWO_WEATHERS_HOP, direction: wingull.direction }, ms => director.wait(ms)));
                await shakeOff(ctx, wingull);
            }
            await director.emote(wingull.sprite, '…', 700);
        }
        await ctx.say(say(L.note));

        // Back out to sea: a messenger, not a guest.
        if (wingull) {
            if (still) {
                stage.remove(wingull);
            } else {
                const out = overTheSea(ctx, land, walker, M.leaveDx);
                await Promise.all([wingull.walkTo(out, M.flightPxPerSec), director.wait(500).then(() => wingull.fadeTo(0, 500))]);
                stage.remove(wingull);
            }
            cast.splice(cast.indexOf(wingull), 1);
        }

        // The pair to each other; "(squinting up)" at the sky.
        const close = say(L.close);
        await ctx.say(
            close.map((line, i) => {
                const cue =
                    i === 0
                        ? () => {
                              if (!partner) return;
                              partner.faceToward(walker);
                              ctx.facePlayer?.(stageDirection(partner.position.x - walker.x, partner.position.y - walker.y));
                          }
                        : i === close.length - 1
                          ? () => partner?.face('up')
                          : undefined;
                if (!cue) return line;
                const before = line.onShow;
                return {
                    ...line,
                    onShow: () => {
                        before?.();
                        cue();
                    },
                };
            }),
        );
    } finally {
        for (const actor of cast) stage.remove(actor);
        ctx.restoreCamera();
    }
}

/**
 * The Clash's three on the coast painting (painting px): where each stands, and where it goes.
 * Kyogre and Groudon stand clear of the story box, which covers the painting's bottom fifth.
 */
export const CLASH_STAGING = {
    kyogre: { species: 'Kyogre', facing: 'right', at: { x: 72, y: 120 }, exit: { x: 72, y: 186 } },
    groudon: { species: 'Groudon', facing: 'left', at: { x: 246, y: 112 }, exit: { x: 350, y: 112 } },
    rayquaza: { species: 'Rayquaza', facing: 'down', at: { x: 160, y: -40 }, land: { x: 160, y: 58 }, exit: { x: 160, y: -60 } },
} as const satisfies Record<string, { species: string; facing: Direction8; at: BackdropPoint; exit: BackdropPoint; land?: BackdropPoint }>;

/**
 * The Clash's set pieces (owner R12): which look plays where on the
 * painting, in the order the scene plays them. `beat` names the moment:
 * `clash` with the rain-and-sun flares, `quake` on the thunder and the
 * earthquake, `land` once Rayquaza is down. Each is centered on where its
 * guardian stands (`CLASH_STAGING`), so it plays even when a sprite is late.
 */
export const CLASH_RINGS: readonly { beat: 'clash' | 'quake' | 'land'; look: LegendRingLook; at: BackdropPoint }[] = [
    { beat: 'clash', look: 'sea', at: CLASH_STAGING.kyogre.at },
    { beat: 'clash', look: 'magma', at: CLASH_STAGING.groudon.at },
    { beat: 'quake', look: 'sea', at: CLASH_STAGING.kyogre.at },
    { beat: 'quake', look: 'magma', at: CLASH_STAGING.groudon.at },
    { beat: 'land', look: 'storm', at: CLASH_STAGING.rayquaza.land },
];

/** Play one beat's rings on the painting, under the cast; nothing on plain black. */
function clashRings(ctx: Pick<Act2SquareContext, 'scene'>, held: HeldBlack, beat: (typeof CLASH_RINGS)[number]['beat'], still: boolean): Promise<void> {
    const frame = legendRingFrame(ctx.scene.cameras.main, 0);
    return Promise.all(
        CLASH_RINGS.filter(ring => ring.beat === beat).map(ring => {
            const point = held.screenPoint(ring.at);
            if (!point) return Promise.resolve();
            return bounded(
                playLegendRings(ctx.scene, ring.look, point, { frame, depth: BACKDROP_UNDER_CAST_DEPTH, scrollFactor: 0, reducedMotion: still }).done,
            );
        }),
    ).then(() => undefined);
}

/** What the Clash loads before it plays (the hub passes it to `playAct2Square`). */
export const CLASH_ANIMATIONS: CutsceneAnimationDecl = Object.values(CLASH_STAGING).map(member => ({
    species: member.species,
    animations: CUTSCENE_WALK_ANIMATIONS,
}));

/**
 * Spawn a species and pin it on the painting, or null: plain black, a
 * sprite that will not load in time (a late one is struck as it lands), or
 * the painting gone. `member.variant` is a coat (the player's own hero and
 * Partner: `spriteVariantFor`); the Clash's three and A3-3b's gang have none.
 * `member.scale` sizes it against the painting (A2-5e's Ampharos is small
 * under his lighthouse); absent, one sprite pixel to a painting pixel.
 */
export async function stageInPainting(
    ctx: Pick<Act2SquareContext, 'stage' | 'waypoint'>,
    held: HeldBlack,
    member: { species: string; facing: Direction8; at: BackdropPoint; variant?: SpriteVariant; scale?: number; silhouette?: boolean },
    inMs: number,
): Promise<StageActor | null> {
    // A painting, or a blank stage held on purpose (`overBlack`'s `blankStage`).
    if (!(held.canStage ?? held.hasBackdrop)) return null;
    let late = false;
    // On the painting, not the map: neither its ground nor its y-sort (`StageFooting`).
    const work = ctx.stage.spawn(member.species, ctx.waypoint('spawn'), { facing: member.facing, footing: 'air', variant: member.variant }).then(actor => {
        if (late && actor) ctx.stage.remove(actor);
        return late ? null : actor;
    });
    const actor = (await bounded(work, BACKDROP_LOAD_TIMEOUT_MS)) ?? null;
    if (!actor) {
        late = true;
        return null;
    }
    // A shadow (the buyer, A3-4a): black before it is ever seen (`silhouette.ts`).
    if (member.silhouette) actor.sprite.setTint(SILHOUETTE_TINT);
    if (!(await placeStoryActor(held, actor, member.at, { inMs, scale: member.scale }))) {
        ctx.stage.remove(actor);
        return null;
    }
    return actor;
}

/** A2-3d: the Clash at the Sealed Coast, over its painting with the three on it. */
export async function playClash(ctx: Act2SquareContext): Promise<void> {
    const say = linesFor(ctx);
    const L = ACT2_SHORE_LINES.clash;
    const still = ctx.reducedMotion();
    const black = await overBackdrop(ctx.scene, 'sealed-coast-clash', still ? 0 : 900);
    const S = CLASH_STAGING;
    const cast: StageActor[] = [];
    const keep = (actor: StageActor | null) => {
        if (actor) cast.push(actor);
        return actor;
    };
    try {
        // The battle is the score's opening (`story-score.config.ts`); the cue is Rayquaza's.
        const [kyogre, groudon] = await Promise.all([
            stageInPainting(ctx, black, S.kyogre, still ? 0 : 600).then(keep),
            stageInPainting(ctx, black, S.groudon, still ? 0 : 600).then(keep),
        ]);
        await ctx.say(say(L.open));
        // Rain and sun across the screen at once, the surge and the heat off each of them.
        await Promise.all([
            black.flare(CLASH_LIGHT.rain, { peak: 0.45, inMs: still ? 0 : 500, holdMs: 300, outMs: still ? 0 : 700 }),
            black.flare(CLASH_LIGHT.sun, { peak: 0.35, inMs: still ? 0 : 700, holdMs: 300, outMs: still ? 0 : 700 }),
            clashRings(ctx, black, 'clash', still),
        ]);
        await ctx.say(say(L.fight));
        // Thunder and an earthquake, the same rumble, and both of them again.
        if (!still) ctx.director.rumble('heavy', { reducedMotion: still });
        await Promise.all([ctx.director.wait(still ? 300 : 1200), clashRings(ctx, black, 'quake', still)]);
        await ctx.say(say(L.silence));
        // A roar from straight above: the sky comes down, down the light, on its own music.
        ctx.playScoreCue();
        const rayquaza = keep(await stageInPainting(ctx, black, S.rayquaza, 0));
        await Promise.all([
            black.flare(CLASH_LIGHT.sky, { peak: 0.5, inMs: still ? 0 : 900, holdMs: 400, outMs: still ? 0 : 1200 }),
            // Its storm breaks the moment it is down.
            (rayquaza ? black.moveTo(rayquaza.sprite, S.rayquaza.land, still ? 0 : 1600) : Promise.resolve()).then(() =>
                clashRings(ctx, black, 'land', still),
            ),
        ]);
        await ctx.say(say(L.sky));
        // Kyogre sinks, Groudon stomps off inland, Rayquaza goes back up.
        groudon?.driver.playWalk('right');
        if (kyogre) void black.moveTo(kyogre.sprite, S.kyogre.exit, still ? 0 : 1400, { alpha: 0 });
        if (groudon) void black.moveTo(groudon.sprite, S.groudon.exit, still ? 0 : 2600);
        await ctx.say(say([L.apart[0]]));
        if (rayquaza) void black.moveTo(rayquaza.sprite, S.rayquaza.exit, still ? 0 : 1600);
        await ctx.say(say(L.apart.slice(1)));
        await black.lift(still ? 0 : 900);
        await ctx.say(say(L.close));
    } finally {
        black.destroy();
        for (const actor of cast) ctx.stage.remove(actor);
        ctx.restoreTheme();
        ctx.restoreCamera();
    }
}
