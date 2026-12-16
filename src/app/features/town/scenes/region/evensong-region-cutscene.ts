// stage-audit: features/town/scenes/region/evensong-region-cutscene.spec.ts
import type { CutsceneAnimationDecl, StageActor, StagePoint } from '../../../../shared/lib/cutscene-stage/cutscene-stage';
import { spriteVariantFor } from '../../../../shared/lib/sprites/sprite-variant';
import { bounded, fadeCameraOut } from '../../../../core/scenes/base/camera-fade';
import { CAMERA_FADE_EVENTS } from '../../../../core/scenes/base/camera-fade-events';
import type { StoryScript } from '../../../story/lib/story-script';
import type { SceneLine } from '../../../story/scenes/story-staging';
import { lightScene } from '../../../story/scenes/story-staging';
import { SALTLIGHT_LAMP } from '../district/act2-landing-cutscenes';
import { ACT4_SQUARE_CAST, ACT4_SQUARE_LINES, EVENSONG_DANCE_LINE, act4SquareLines, type BlankLanternAnswer } from '../hub-world/act4-square-cutscenes';
import { paintingAnimations } from '../hub-world/painting-cast';
import { cueLines } from '../hub-world/line-cues';
import { EVENSONG_LAMPS, EVENSONG_MAP } from './region-maps';
import {
    framing,
    mapLamp,
    markFrom,
    regionStoryKit,
    townsfolkSpot,
    walkMs,
    type MapLamp,
    type MarkOffset,
    type RegionStoryContext,
    type RegionStoryKit,
} from './region-story-staging';

/**
 * A4-7c, Evensong, told in the Partner's town itself (R85, doc 71 §15 item
 * 14). The square hands it over (`region-story-handoff.ts`),
 * `EvensongScene` plays it on arrival, records the beat and sends the player
 * back to where they stood in the square. The lines are the square's
 * (`ACT4_SQUARE_LINES.evensong`), so the story browser's Script tab still
 * reads them there; `playEvensong` is what the square tells over the
 * `partner-town-dusk` painting while this map's painting will not load.
 *
 * At dusk whatever the hour (the map graded, `lightScene`):
 *
 * - The hero and the Partner walk in by the lane from the square to the
 *   bakery, where Slurpuff stands at the door. On "takes the bun, bites"
 *   (`EVENSONG_DANCE_LINE`) the Partner does the little dance, facing
 *   Slurpuff.
 * - The lamps light door by door down the lane, on the lamps lines: the
 *   west doors for Persian, who is paying for them and stands in the lane's
 *   north gap, then the east doors and the tower's two with the hill road
 *   above them in view (the Darkrai on it is not staged, doc 71 §28: it
 *   "comes no closer"). Each is a glow over the painted lantern
 *   (`mapLamp`), at `EVENSONG_LAMPS`' flame points, above the grade. For "looking up the hill" the
 *   Partner turns to the hill road.
 * - The pair walk on along the lane to the blue step, where someone small
 *   (a Togekiss) is sitting, and the Partner and Togekiss talk.
 * - The score's cue (`playScoreCue`: "Goodnight") and the camera goes to
 *   the tower, Chime at its door; the Partner's `blank-lantern` line back
 *   with the pair when there is an answer; and last the camera goes down to
 *   the river, Whiscash on the bench, for the river lines.
 *
 * It ends on a fade that the region holds while it sends the player home.
 * Under reduced motion nobody walks and nothing pans: the pair are placed on
 * their marks, the camera cuts, and the lamps step on. A body whose sprite
 * will not load is left out; its lines still play. The townsfolk stand where
 * the map stands them between scenes (`townsfolkSpot`).
 */

/** The map's points the scene stands its cast on (`region-evensong.json`'s Stations layer). */
export type EvensongAnchor = 'spawn' | 'bakery' | 'step' | 'river' | 'tower' | 'hill';

/**
 * Every mark, as an offset from a point on the map, held to Evensong's
 * collision by `evensong-region-cutscene.spec.ts`:
 *
 * - `enter`, from the arrival (`spawn`): on the lane in from the square, the
 *   hero a step ahead.
 * - `bakery`, from the bakery: on the lane east of Slurpuff at the door, the
 *   Partner nearer, for the bun. The lane between the house fronts is narrow
 *   (its walkable strip is the row just above the doors), so the pair stand
 *   side by side along it.
 * - `step`, from the blue step: on the lane west of the someone small, the
 *   Partner nearer.
 * - `persian`, from the bakery: in the mouth of the gap north of the lane,
 *   east of the bakery, out of the pair's way (the map has no point for
 *   Persian: Persian lives in the square, and comes only to pay).
 */
export const EVENSONG_STORY_MARKS = {
    enter: { hero: { dx: 40, dy: 0 }, partner: { dx: 22, dy: 2 } },
    bakery: { hero: { dx: 56, dy: -8 }, partner: { dx: 36, dy: -8 } },
    step: { hero: { dx: -40, dy: -7 }, partner: { dx: -22, dy: -7 } },
    persian: { dx: 82, dy: -20 },
} as const satisfies Record<string, MarkOffset | Record<'hero' | 'partner', MarkOffset>>;

/**
 * The lamps lit before each lamps line (`EVENSONG_LAMPS` ids), west to east
 * down the lane: the west doors for Persian's line, then the east doors and
 * the tower's two for the line about the hill road. The Partner's line after
 * them lights nothing: every lamp is lit by then.
 */
export const EVENSONG_LAMP_ORDER = {
    persian: ['south-w', 'north-w', 'south-mid'],
    hill: ['north-step', 'south-e', 'north-e', 'tower-door', 'tower-plaza'],
} as const satisfies Record<string, readonly string[]>;

/** Each lamp coming up: a glow over the painted lantern, then burning. */
export const EVENSONG_LAMP_BEATS = {
    lit: { peak: 0.55, inMs: 380 },
} as const;

/** The Partner's facing for the little dance: to Slurpuff, at the bakery door to the west. */
export const EVENSONG_DANCE_FACING = 'left';

/** Where Evensong's people stand; null for one the map has no point for. */
export interface EvensongSpots {
    slurpuff: StagePoint | null;
    togekiss: StagePoint | null;
    whiscash: StagePoint | null;
    chime: StagePoint | null;
    persian: StagePoint | null;
}

export function evensongSpots(anchor: (name: EvensongAnchor) => StagePoint | null): EvensongSpots {
    const spot = (poi: 'bakery' | 'step' | 'river' | 'tower', npc: string) => {
        const point = anchor(poi);
        return point ? townsfolkSpot(EVENSONG_MAP, poi, npc, point) : null;
    };
    const bakery = anchor('bakery');
    return {
        slurpuff: spot('bakery', 'slurpuff'),
        togekiss: spot('step', 'someone-small'),
        whiscash: spot('river', 'whiscash'),
        chime: spot('tower', 'chime'),
        persian: bakery ? markFrom(bakery, EVENSONG_STORY_MARKS.persian) : null,
    };
}

/** What A4-7c loads before its first beat: the pair walk, the Partner dances (as `evensongAnimations`); the townsfolk stand (Idle). */
export function evensongMapAnimations(script: StoryScript): CutsceneAnimationDecl {
    const C = ACT4_SQUARE_CAST;
    return paintingAnimations([
        { species: script.cast.hero.species, walks: true },
        { species: script.cast.partner.species, walks: true, dances: true },
        { species: C.slurpuff.species },
        { species: C.persian.species },
        { species: C.togekiss.species },
        { species: C.chime.species },
        { species: C.whiscash.species },
    ]);
}

/** The flame points of some of `EVENSONG_LAMPS`, by id, in the order asked. */
function lampPoints(ids: readonly string[]): StagePoint[] {
    return ids.flatMap(id => {
        const lamp = EVENSONG_LAMPS.find(row => row.id === id);
        return lamp ? [{ x: lamp.light.x, y: lamp.light.y }] : [];
    });
}

/** Light lamps one after another, door by door, each left burning; each pushed to `into` for the strike. */
async function lightDoorByDoor(ctx: RegionStoryContext, kit: RegionStoryKit, points: readonly StagePoint[], into: MapLamp[]): Promise<void> {
    for (const at of points) {
        const lamp = mapLamp(ctx.scene, ctx.director, at, SALTLIGHT_LAMP, kit.still);
        into.push(lamp);
        await lamp.flare(EVENSONG_LAMP_BEATS.lit);
        lamp.burn();
    }
}

/**
 * A4-7c on Evensong's map. Resolves true once told to its last line, the
 * camera faded to black for the way home; throws whatever a beat threw.
 * Strikes its set in `finally` either way (the cast, the grade, the lamps),
 * and the walker stands where the hero stood.
 */
export async function playEvensongOnMap(ctx: RegionStoryContext, opts: { lantern: BlankLanternAnswer | null }): Promise<boolean> {
    const say = act4SquareLines(ctx.script, ctx.speciesName);
    const tell = (table: readonly SceneLine[]) => ctx.say(say(table));
    const L = ACT4_SQUARE_LINES.evensong;
    const M = EVENSONG_STORY_MARKS;
    const C = ACT4_SQUARE_CAST;
    const kit = regionStoryKit(ctx);
    const camera = ctx.scene.cameras.main;
    const anchor = (name: EvensongAnchor) => ctx.anchor(name);
    const spots = evensongSpots(anchor);
    const spawn = anchor('spawn');
    const bakery = anchor('bakery');
    const step = anchor('step');
    const hill = anchor('hill');
    const lamps: MapLamp[] = [];
    let light: { destroy(): void } | null = null;
    let hero: StageActor | null = null;

    try {
        await bounded(ctx.stage.ensureLoaded(evensongMapAnimations(ctx.script)));
        light = lightScene(ctx.scene, 'dusk', { reducedMotion: kit.still });
        const { hero: heroMember, partner: partnerMember } = ctx.script.cast;
        const start = kit.still ? (bakery ? { at: bakery, marks: M.bakery } : null) : spawn ? { at: spawn, marks: M.enter } : null;
        const [heroActor, partner, slurpuff, persian, togekiss, chime, whiscash] = await Promise.all([
            start ? kit.stand(heroMember.species, markFrom(start.at, start.marks.hero), { facing: 'right', footing: 'ground', variant: spriteVariantFor(heroMember) }) : null,
            start ? kit.stand(partnerMember.species, markFrom(start.at, start.marks.partner), { facing: 'right', footing: 'ground', variant: spriteVariantFor(partnerMember) }) : null,
            spots.slurpuff ? kit.stand(C.slurpuff.species, spots.slurpuff, { facing: 'down', footing: 'post' }) : null,
            spots.persian ? kit.stand(C.persian.species, spots.persian, { facing: 'down', footing: 'ground' }) : null,
            spots.togekiss ? kit.stand(C.togekiss.species, spots.togekiss, { facing: 'down', footing: 'post' }) : null,
            spots.chime ? kit.stand(C.chime.species, spots.chime, { facing: 'down', footing: 'post' }) : null,
            spots.whiscash ? kit.stand(C.whiscash.species, spots.whiscash, { facing: 'down', footing: 'post' }) : null,
        ]);
        hero = heroActor;
        ctx.setPlayerVisible(false);
        const pairAt = () => [hero?.position, partner?.position].filter((at): at is StagePoint => !!at);

        // In by the lane from the square, to the bakery, the camera with them.
        const heroAtBakery = bakery ? markFrom(bakery, M.bakery.hero) : null;
        const partnerAtBakery = bakery ? markFrom(bakery, M.bakery.partner) : null;
        if (!kit.still && hero) {
            camera.stopFollow();
            camera.centerOn(hero.position.x, hero.position.y);
        }
        const bakeryView = [heroAtBakery, partnerAtBakery, spots.slurpuff].filter((at): at is StagePoint => at !== null);
        const walkIn = heroAtBakery && hero ? walkMs(hero.position, heroAtBakery) : 900;
        await bounded(Promise.all([
            bakeryView.length > 0 ? kit.look(framing(bakeryView), walkIn) : Promise.resolve(),
            heroAtBakery ? kit.move(hero, heroAtBakery) : Promise.resolve(),
            partnerAtBakery ? kit.move(partner, partnerAtBakery) : Promise.resolve(),
        ]));
        if (spots.slurpuff) {
            hero?.faceToward(spots.slurpuff);
            partner?.faceToward(spots.slurpuff);
        }
        await tell(L.open);

        // The bakery: Slurpuff, to the Partner; the bun, and the little dance.
        if (slurpuff) slurpuff.faceToward(partner?.position ?? hero?.position ?? slurpuff.position);
        await ctx.say(
            cueLines(say(L.lane), {
                [EVENSONG_DANCE_LINE]: () => {
                    if (partner) void ctx.director.dance(partner, { facing: EVENSONG_DANCE_FACING, reducedMotion: kit.still });
                },
            }),
        );

        // The lamps, door by door down the lane: the west doors for Persian, who is paying.
        const west = lampPoints(EVENSONG_LAMP_ORDER.persian);
        if (west.length > 0) {
            await kit.look(framing([...west, ...(spots.persian ? [spots.persian] : [])]), 1000);
            persian?.faceToward(framing(west));
        }
        await lightDoorByDoor(ctx, kit, west, lamps);
        await tell(L.lamps.slice(0, 1));
        // The east doors and the tower's two, the hill road above them in view.
        const east = lampPoints(EVENSONG_LAMP_ORDER.hill);
        const hillView = [...east, ...(hill ? [hill] : [])];
        if (hillView.length > 0) await kit.look(framing(hillView), 1200);
        await lightDoorByDoor(ctx, kit, east, lamps);
        await tell(L.lamps.slice(1, 2));
        // Back with the pair: the Partner looks up the hill.
        const pairView = pairAt();
        if (pairView.length > 0) await kit.look(framing(pairView), 1000);
        if (hill) partner?.faceToward(hill);
        await tell(L.lamps.slice(2));

        // On along the lane to the blue step, the someone small sitting on it.
        const heroAtStep = step ? markFrom(step, M.step.hero) : null;
        const partnerAtStep = step ? markFrom(step, M.step.partner) : null;
        const stepView = [heroAtStep, partnerAtStep, spots.togekiss].filter((at): at is StagePoint => at !== null);
        const walkOn = heroAtStep && hero ? walkMs(hero.position, heroAtStep) : 900;
        await bounded(Promise.all([
            stepView.length > 0 ? kit.look(framing(stepView), walkOn) : Promise.resolve(),
            heroAtStep ? kit.move(hero, heroAtStep) : Promise.resolve(),
            partnerAtStep ? kit.move(partner, partnerAtStep) : Promise.resolve(),
        ]));
        if (spots.togekiss) {
            hero?.faceToward(spots.togekiss);
            partner?.faceToward(spots.togekiss);
        }
        await tell(L.step.slice(0, 1));
        if (togekiss) togekiss.faceToward(partner?.position ?? hero?.position ?? togekiss.position);
        const bell = L.step.findIndex(line => line.key === 'story.act4.evensong.step.6');
        await tell(L.step.slice(1, bell));
        // "(seeing the bell in your paw)"
        if (togekiss) void bounded(ctx.director.emote(togekiss.sprite, '!', 600));
        await tell(L.step.slice(bell));

        // The score's cue: "Goodnight" from the tower, Chime singing at its door.
        ctx.playScoreCue?.();
        const towerView = [anchor('tower'), spots.chime].filter((at): at is StagePoint => at !== null);
        if (towerView.length > 0) await kit.look(framing(towerView), 1200);
        if (spots.chime) {
            hero?.faceToward(spots.chime);
            partner?.faceToward(spots.chime);
        }
        if (chime) void bounded(ctx.director.emote(chime.sprite, '♪', 900));
        await tell(L.tower);

        // The Partner's `blank-lantern` line, to the hero.
        if (opts.lantern) {
            const back = pairAt();
            if (back.length > 0) await kit.look(framing(back), 1000);
            if (hero) partner?.faceToward(hero.position);
            await tell(L[opts.lantern]);
        }

        // Down by the river, Whiscash on the bench with the shell.
        const riverView = [anchor('river'), spots.whiscash].filter((at): at is StagePoint => at !== null);
        if (riverView.length > 0) await kit.look(framing(riverView), 1200);
        if (whiscash) void bounded(ctx.director.emote(whiscash.sprite, '…', 700));
        await tell(L.river);

        await bounded(fadeCameraOut(camera, 900, CAMERA_FADE_EVENTS));
        return true;
    } finally {
        const standAt = hero?.position;
        kit.strike();
        for (const lamp of lamps) lamp.destroy();
        light?.destroy();
        if (standAt) ctx.standPlayer(standAt, 'down');
        ctx.setPlayerVisible(true);
        ctx.restoreCamera();
    }
}
