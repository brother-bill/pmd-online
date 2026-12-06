import type Phaser from 'phaser';
import type { CutsceneDirector } from '../../../../shared/lib/cutscene-stage/cutscene-director';
import type {
    CutsceneAnimationDecl,
    CutsceneAnimationNeed,
    CutsceneStage,
    StageActor,
    StagePoint,
} from '../../../../shared/lib/cutscene-stage/cutscene-stage';
import { CUTSCENE_WALK_ANIMATIONS, SLEEP_POSE_ANIMATIONS } from '../../../../shared/config/sprite-animation-sets';
import type {
    StoryLine,
    StoryTextResult,
} from '../../../story/ui/dialog/story-text-dialog/story-text-dialog.component';
import type { StoryScript } from '../../../story/lib/story-script';
import { spriteVariantFor } from '../../../../shared/lib/sprites/sprite-variant';
import { BALANCE } from '../../../../shared/config/balance.config';
import { bounded, fadeCameraOut } from '../../../../core/scenes/base/camera-fade';
import { CAMERA_FADE_EVENTS } from '../../../../core/scenes/base/camera-fade-events';
import { SQUARE_V5_LIGHT_MAP_DEPTH } from './square-v5-layout';

/**
 * Jirachi's Week in the square (doc 68 §2.6): the day-scenes that play the
 * first time the player enters the square on a day the Week has unlocked.
 * Jirachi sleeps on the crossroads stone between them (`SquareSleeper`, the
 * square's own, at `SquareLayout.jirachiStone`), and each scene stages its
 * own Jirachi on that very spot and the rest of its cast around it
 * (`JIRACHI_STAGE`).
 *
 * Built here: day 1 (A2-0c, "A star that yawned"), days 2, 3, 5 and 6.
 * Day 4 (the Lantern Festival, A2-4b) and day 7 (Wish Cave, A2-4c) are their
 * own tickets; the campaign declares them `planned`. While day 4 is due the
 * square pushes it with a short line from the stone (`playFestivalPush`,
 * decided by `festival-push.ts`).
 *
 * Every line is a key from `JIRACHI_WEEK_LINES`, which the story browser's
 * Script tab imports (`story-script-catalog.ts`) rather than copies.
 */

export const JIRACHI = { species: 'Jirachi', dexNo: 385 } as const;
export const KECLEON = { species: 'Kecleon', dexNo: 352 } as const;
export const CHIMECHO = { species: 'Chimecho', dexNo: 358 } as const;
/** The party post's Chimecho goes by Chime (`act2-square-cutscenes.ts`' cast, the story guests). */
export const CHIME_NAME = 'Chime';
export const WHISCASH = { species: 'Whiscash', dexNo: 340 } as const;

/** The square station each townsfolk keeps (`square-stations.ts`): green Kecleon's shop, Chime's party post. */
export const KECLEON_STATION = 'shop';
export const CHIME_STATION = 'party';

/** A stage mark, in px from Jirachi's spot on the stone. */
export interface StageOffset {
    readonly dx: number;
    readonly dy: number;
}

/**
 * Where the Week's cast stands, from Jirachi's spot on the stone (the
 * sleeper's, so the staged Jirachi wakes exactly where the sleeper lay).
 * `square-actors.spec.ts` stands every mark against the keepers left in
 * view, on every square.
 */
export const JIRACHI_STAGE = {
    /** The hero and the Partner, side by side on the stone's south side. */
    hero: { dx: -18, dy: 32 },
    partner: { dx: 16, dy: 32 },
    /** The Partner with no hero beside them (day 6, before they sit). */
    partnerAlone: { dx: 0, dy: 32 },
    /** Day 1: where the pair start their walk home, west of the stone. */
    heroFrom: { dx: -70, dy: 32 },
    partnerFrom: { dx: -50, dy: 32 },
    /** Day 1: the star, high over the stone, and where it comes down. */
    starFrom: { dx: 30, dy: -108 },
    starTo: { dx: 0, dy: -8 },
    /** Who comes to ask, a step off the stone: green Kecleon west, Chime and Whiscash east. */
    kecleon: { dx: -28, dy: 8 },
    chimecho: { dx: 28, dy: 8 },
    whiscash: { dx: 28, dy: 10 },
    /** Day 6: the Partner sits on the stone's rim, and Jirachi drifts over to them. */
    rimPartner: { dx: 22, dy: 12 },
    hush: { dx: 10, dy: 6 },
    /** What the camera holds on. */
    camera: { dx: 0, dy: 14 },
} as const satisfies Record<string, StageOffset>;

/** A mark on the stage, from Jirachi's spot. */
export function stageMark(stone: StagePoint, mark: StageOffset): StagePoint {
    return { x: stone.x + mark.dx, y: stone.y + mark.dy };
}

/**
 * Keepers a square has stood on the stone's rim. Each steps out while a Week
 * scene plays, the way the townsfolk and the sitters do, but only while
 * they are actually on the stage (`jirachiStageClears`).
 *
 * Ampharos stood on its south-west rim, where the pair walk in on day 1 and
 * a step from the hero's mark. Since 2026-11-22 his desk is at his own house
 * in the south-east corner, ~285 px off, and nobody steps out on a square
 * that stands him there. The live contract keeps him on the rim until its
 * re-export is uploaded, and there he still steps out.
 */
export const JIRACHI_STAGE_RIM_KEEPERS: readonly string[] = ['guild'];

/** How far from Jirachi's spot the Week's stage reaches, world px: every mark in `JIRACHI_STAGE` is inside it. */
export const JIRACHI_STAGE_REACH_PX = 128;

/** The keepers who step out for a Week scene: those of `JIRACHI_STAGE_RIM_KEEPERS` standing on its stage now. */
export function jirachiStageClears(stone: StagePoint, npcAt: (stationKey: string) => StagePoint | null): string[] {
    return JIRACHI_STAGE_RIM_KEEPERS.filter(key => {
        const at = npcAt(key);
        return at !== null && Math.hypot(at.x - stone.x, at.y - stone.y) <= JIRACHI_STAGE_REACH_PX;
    });
}

/** The station a day's own visitor walks from, hidden while its staged twin acts (days 2 and 3). */
export function jirachiDayStation(day: BuiltJirachiDay): string | null {
    return day === 2 ? KECLEON_STATION : day === 3 ? CHIME_STATION : null;
}

/** Who stands on a mark. */
export type JirachiStageRole = 'jirachi' | 'hero' | 'partner' | 'kecleon' | 'chimecho' | 'whiscash';

/**
 * Every mark a day's cast stands still on, start and rest: what
 * `square-actors.spec.ts` judges against the keepers left in view. Built from
 * `JIRACHI_STAGE`, the table the play functions below stage from.
 * `southRoad` is the south road's landing (`JirachiWeekContext.southRoad`).
 */
export function jirachiStageMarks(day: BuiltJirachiDay, stone: StagePoint, southRoad: StagePoint): { role: JirachiStageRole; at: StagePoint }[] {
    const at = (mark: StageOffset) => stageMark(stone, mark);
    const marks: { role: JirachiStageRole; at: StagePoint }[] = [{ role: 'jirachi', at: { ...stone } }];
    if (day === 6) {
        marks.push({ role: 'partner', at: at(JIRACHI_STAGE.rimPartner) }, { role: 'jirachi', at: at(JIRACHI_STAGE.hush) });
        return marks;
    }
    marks.push({ role: 'hero', at: at(JIRACHI_STAGE.hero) }, { role: 'partner', at: at(JIRACHI_STAGE.partner) });
    if (day === 1) marks.push({ role: 'hero', at: at(JIRACHI_STAGE.heroFrom) }, { role: 'partner', at: at(JIRACHI_STAGE.partnerFrom) });
    if (day === 2) marks.push({ role: 'kecleon', at: at(JIRACHI_STAGE.kecleon) });
    if (day === 3) marks.push({ role: 'chimecho', at: at(JIRACHI_STAGE.chimecho) });
    if (day === 5) marks.push({ role: 'whiscash', at: at(JIRACHI_STAGE.whiscash) }, { role: 'whiscash', at: whiscashFrom(stone, southRoad) });
    return marks;
}

/** Day 5: Whiscash comes up the south road from the Landing, from below the stone. */
function whiscashFrom(stone: StagePoint, southRoad: StagePoint): StagePoint {
    return { x: southRoad.x, y: Math.min(southRoad.y, stone.y + 110) };
}

/** The days this file plays. */
export type BuiltJirachiDay = 1 | 2 | 3 | 5 | 6;
export const BUILT_JIRACHI_DAYS: readonly BuiltJirachiDay[] = [1, 2, 3, 5, 6];

export function isBuiltJirachiDay(day: number): day is BuiltJirachiDay {
    return (BUILT_JIRACHI_DAYS as readonly number[]).includes(day);
}

/** Who says a line: the scene's own cast, by role. */
export type JirachiLineSpeaker = 'jirachi' | 'partner' | 'hero' | 'kecleon' | 'chimecho' | 'whiscash' | 'narrator';
export interface JirachiLine {
    who: JirachiLineSpeaker;
    key: string;
    emotion?: string;
}

const j = (key: string, emotion?: string): JirachiLine => ({ who: 'jirachi', key, ...(emotion ? { emotion } : {}) });
const p = (key: string, emotion?: string): JirachiLine => ({ who: 'partner', key, ...(emotion ? { emotion } : {}) });
const k = (key: string, emotion?: string): JirachiLine => ({ who: 'kecleon', key, ...(emotion ? { emotion } : {}) });
const c = (key: string, emotion?: string): JirachiLine => ({ who: 'chimecho', key, ...(emotion ? { emotion } : {}) });
const w = (key: string, emotion?: string): JirachiLine => ({ who: 'whiscash', key, ...(emotion ? { emotion } : {}) });

/**
 * The Week's lines, scene by scene, in the order they are said. Stage
 * directions live in the play functions below; the Script tab adds them.
 */
export const JIRACHI_WEEK_LINES = {
    /** Said first on any day 2–6 when the player stayed away `BALANCE.jirachiWeek.lateAfterDays` game days or more. */
    late: [j('story.act2.jirachi.late.1', 'Angry')],
    day1: {
        sighting: [p('story.act2.jirachi.day1.sighting.1', 'Surprised')],
        wake: [
            j('story.act2.jirachi.day1.1'),
            j('story.act2.jirachi.day1.2'),
            j('story.act2.jirachi.day1.3'),
            p('story.act2.jirachi.day1.4', 'Surprised'),
            j('story.act2.jirachi.day1.5', 'Happy'),
        ],
    },
    day2: {
        ask: [
            k('story.act2.jirachi.day2.1'),
            j('story.act2.jirachi.day2.2'),
            k('story.act2.jirachi.day2.3', 'Determined'),
            j('story.act2.jirachi.day2.4'),
        ],
        /** After a long time. */
        again: [
            k('story.act2.jirachi.day2.5', 'Sad'),
            j('story.act2.jirachi.day2.6'),
            j('story.act2.jirachi.day2.7'),
        ],
        /** Jirachi is asleep before it lands. */
        after: [k('story.act2.jirachi.day2.8')],
    },
    day3: {
        visit: [c('story.act2.jirachi.day3.1', 'Happy'), c('story.act2.jirachi.day3.2')],
        after: [
            c('story.act2.jirachi.day3.3', 'Happy'),
            c('story.act2.jirachi.day3.4'),
            p('story.act2.jirachi.day3.5'),
            // Owner 2026-11-29: the buyer's work felt before it is named. Chime
            // carries its sweet smell (A3-3d: "it gave me something sweet").
            p('story.act2.jirachi.day3.6', 'Worried'),
        ],
    },
    day5: [
        w('story.act2.jirachi.day5.1'),
        w('story.act2.jirachi.day5.2'),
        j('story.act2.jirachi.day5.3'),
        j('story.act2.jirachi.day5.4'),
        j('story.act2.jirachi.day5.5', 'Happy'),
        w('story.act2.jirachi.day5.6', 'Happy'),
    ],
    day6: {
        ask: [
            p('story.act2.jirachi.day6.1'),
            j('story.act2.jirachi.day6.2'),
            p('story.act2.jirachi.day6.3', 'Sad'),
        ],
        hush: [
            j('story.act2.jirachi.day6.4'),
            j('story.act2.jirachi.day6.5'),
            j('story.act2.jirachi.day6.6'),
            p('story.act2.jirachi.day6.7', 'Sad'),
            // R51: the Partner, alone with the dozing star, knows who opened
            // the door, so the well's confession has a lead-up the player sees.
            p('story.act2.jirachi.day6.8', 'Sad'),
        ],
    },
} as const;

/** The bubble Jirachi answers with while asleep on the stone (`SquareSleeper`). */
export const JIRACHI_ASLEEP_LINE_KEY = 'story.act2.jirachi.asleep';

/**
 * What Jirachi mumbles from the stone, by where the Week stands: the
 * festival tonight (day 4 waits at the Landing), grumbling while day 7
 * waits on Sky Tower ("Jirachi stays awake, grumbling, until it is",
 * doc 68 §2.6), asking to be walked home once day 7 is due, and asleep
 * otherwise.
 */
export function jirachiSleeperLineKey(week: { next: number | null; waiting: string | null } | null): string {
    if (!week || week.next === null) return JIRACHI_ASLEEP_LINE_KEY;
    if (week.next === 4 && week.waiting === null) return 'story.act2.jirachi.stone.festival';
    if (week.next === 7 && week.waiting === 'sky-tower') return 'story.act2.jirachi.stone.grumble';
    if (week.next === 7 && week.waiting === null) return 'story.act2.jirachi.stone.home';
    return JIRACHI_ASLEEP_LINE_KEY;
}

/** Everything a Week scene needs from the square. */
export interface JirachiWeekContext {
    scene: Phaser.Scene;
    stage: CutsceneStage;
    director: CutsceneDirector;
    script: StoryScript;
    speciesName(species: string): string;
    say(lines: (string | StoryLine)[]): Promise<StoryTextResult>;
    /** Jirachi's spot on the crossroads stone (`SquareLayout.jirachiStone`): every mark is from here. */
    stone(): StagePoint;
    /** The south road's landing, where Whiscash climbs from (day 5). */
    southRoad(): StagePoint;
    /** Live position of a manned station's NPC, or null. */
    npcAt(stationKey: string): StagePoint | null;
    /** Hide a station's own NPC while a staged twin walks for it. */
    setStationNpcVisible(stationKey: string, visible: boolean): void;
    setPlayerVisible(visible: boolean): void;
    /** Game days since the last Week scene, when known (`JirachiWeekState.daysAway`). */
    daysAway: number | null;
    /** The day's music cue (`story-score.config.ts`), and the square's back. */
    playScoreCue(): void;
    restoreTheme(): void;
    restoreCamera(): void;
}

/** What a Week scene asks of its cast (`CutsceneStage.ensureLoaded`). */
export function jirachiWeekAnimations(day: BuiltJirachiDay, script: StoryScript): CutsceneAnimationDecl {
    const cast: CutsceneAnimationNeed[] = [
        { species: JIRACHI.species, animations: [...CUTSCENE_WALK_ANIMATIONS, ...SLEEP_POSE_ANIMATIONS] },
        { species: script.cast.partner.species, animations: CUTSCENE_WALK_ANIMATIONS },
    ];
    if (day !== 6) cast.push({ species: script.cast.hero.species, animations: CUTSCENE_WALK_ANIMATIONS });
    if (day === 2) cast.push({ species: KECLEON.species, animations: CUTSCENE_WALK_ANIMATIONS });
    if (day === 3) cast.push({ species: CHIMECHO.species, animations: CUTSCENE_WALK_ANIMATIONS });
    if (day === 5) cast.push({ species: WHISCASH.species, animations: CUTSCENE_WALK_ANIMATIONS });
    return cast;
}

/** Portrait dex numbers for the caller's pre-warm. */
export function jirachiWeekDexNos(day: BuiltJirachiDay, script: StoryScript): number[] {
    const out: number[] = [JIRACHI.dexNo, script.cast.partner.dexNo, script.cast.hero.dexNo];
    if (day === 2) out.push(KECLEON.dexNo);
    if (day === 3) out.push(CHIMECHO.dexNo);
    if (day === 5) out.push(WHISCASH.dexNo);
    return out;
}

/** Play Jirachi day `day` in the square. */
export async function playJirachiDay(day: BuiltJirachiDay, ctx: JirachiWeekContext): Promise<void> {
    const play = { 1: playDay1, 2: playDay2, 3: playDay3, 5: playDay5, 6: playDay6 }[day];
    const clears = jirachiStageClears(ctx.stone(), key => ctx.npcAt(key));
    for (const key of clears) ctx.setStationNpcVisible(key, false);
    try {
        await play(ctx);
    } finally {
        for (const key of clears) ctx.setStationNpcVisible(key, true);
    }
}

// ─── staging helpers ───

interface Staged {
    jirachi: StageActor | null;
    hero: StageActor | null;
    partner: StageActor | null;
    stone: StagePoint;
    lines(table: readonly JirachiLine[]): StoryLine[];
    tint: Phaser.GameObjects.Rectangle[];
}

/** The time of day a scene is lit at: the square as it is, dusk (day 6) or night (day 1). */
type Light = 'day' | 'dusk' | 'night';

const TINTS: Record<Exclude<Light, 'day'>, readonly { color: number; alpha: number }[]> = {
    dusk: [
        { color: 0xff8a4a, alpha: 0.22 },
        { color: 0x2a1a4a, alpha: 0.25 },
    ],
    night: [{ color: 0x0b1240, alpha: 0.45 }],
};

/**
 * Fade to the stone: the walker hidden, the hero and the Partner (or just
 * the Partner) on the stone's south side, Jirachi on it, asleep, where the
 * sleeper lay. The scene's light is a tint over the live map (the bell
 * vignette's Tier 1 staging).
 */
async function stageAtStone(ctx: JirachiWeekContext, opts: { light: Light; withHero: boolean; jirachi: boolean }): Promise<Staged> {
    const { scene, stage, script } = ctx;
    const camera = scene.cameras.main;
    await fadeCameraOut(camera, 500, CAMERA_FADE_EVENTS);
    ctx.setPlayerVisible(false);
    const tint =
        opts.light === 'day'
            ? []
            : TINTS[opts.light].map((layer, i) =>
                  scene.add
                      .rectangle(camera.width / 2, camera.height / 2, camera.width * 2, camera.height * 2, layer.color)
                      .setScrollFactor(0)
                      .setDepth(9000 + i)
                      .setAlpha(layer.alpha),
              );
    const stone = ctx.stone();
    const view = stageMark(stone, JIRACHI_STAGE.camera);
    camera.stopFollow();
    camera.centerOn(view.x, view.y);

    // Jirachi floats, and sleeps ON the stone (`StageFooting`); the pair stand on the ground below it.
    const jirachi = opts.jirachi
        ? await stage.spawn(JIRACHI.species, { ...stone }, { facing: 'down', depth: 40, footing: 'air' })
        : null;
    jirachi?.driver.setAsleep(true);
    const hero = opts.withHero
        ? await stage.spawn(script.cast.hero.species, stageMark(stone, JIRACHI_STAGE.hero), { facing: 'up', depth: 40, variant: spriteVariantFor(script.cast.hero) })
        : null;
    const partner = await stage.spawn(
        script.cast.partner.species,
        stageMark(stone, opts.withHero ? JIRACHI_STAGE.partner : JIRACHI_STAGE.partnerAlone),
        { facing: 'up', depth: 40, variant: spriteVariantFor(script.cast.partner) },
    );

    const speakers = {
        jirachi: script.as({ ...JIRACHI, name: ctx.speciesName(JIRACHI.species) }),
        kecleon: script.as({ ...KECLEON, name: ctx.speciesName(KECLEON.species) }),
        // Chime by name, as every other scene says it: this is the first scene
        // in story order where Chime speaks, so the name arrives with it.
        chimecho: script.as({ ...CHIMECHO, name: CHIME_NAME }),
        whiscash: script.as({ ...WHISCASH, name: ctx.speciesName(WHISCASH.species) }),
    };
    const lines = (table: readonly JirachiLine[]): StoryLine[] =>
        table.map(line => {
            switch (line.who) {
                case 'partner':
                    return script.partner(line.key, line.emotion);
                case 'hero':
                    return script.hero(line.key, line.emotion);
                case 'narrator':
                    return script.narrator(line.key);
                default:
                    return speakers[line.who](line.key, line.emotion);
            }
        });
    return { jirachi, hero, partner, stone, lines, tint };
}

/** Fade out, take the staging down, and give the square back. */
async function closeAtStone(ctx: JirachiWeekContext, staged: Staged): Promise<void> {
    const camera = ctx.scene.cameras.main;
    await ctx.director.wait(600);
    await fadeCameraOut(camera, 900, CAMERA_FADE_EVENTS);
    for (const layer of staged.tint) layer.destroy();
    ctx.stage.destroyAll();
    ctx.setPlayerVisible(true);
    ctx.restoreTheme();
    ctx.restoreCamera();
    camera.fadeIn(600, 0, 0, 0);
}

/** Jirachi stirs: up off the stone, facing whoever it is talking to. */
function wake(staged: Staged, toward?: StagePoint): void {
    staged.jirachi?.driver.setAsleep(false);
    if (toward) staged.jirachi?.faceToward(toward);
}

/** …and drifts off again, mid-thought if it likes. */
async function doze(ctx: JirachiWeekContext, staged: Staged): Promise<void> {
    if (!staged.jirachi) return;
    staged.jirachi.face('down');
    staged.jirachi.driver.setAsleep(true);
    await ctx.director.emote(staged.jirachi.sprite, 'z', 700, '#e8ecff');
}

/** Days 2–6 open on the late line when the player kept Jirachi waiting. */
async function maybeLate(ctx: JirachiWeekContext, staged: Staged): Promise<void> {
    if (ctx.daysAway === null || ctx.daysAway < BALANCE.jirachiWeek.lateAfterDays) return;
    wake(staged, staged.partner?.position);
    await ctx.say(staged.lines(JIRACHI_WEEK_LINES.late));
}

// ─── day 1: A2-0c "A star that yawned" ───

/**
 * Night. The team walking home sees a star come down, slowly, the wrong way
 * for a shooting star, onto the crossroads stone. It is small, and asleep,
 * and snoring. It wakes just long enough to move in.
 */
async function playDay1(ctx: JirachiWeekContext): Promise<void> {
    const { scene, director } = ctx;
    const staged = await stageAtStone(ctx, { light: 'night', withHero: true, jirachi: false });
    const { stone } = staged;
    ctx.playScoreCue();
    // Walking home: the pair start west of the stone and stroll toward it.
    const heroFrom = stageMark(stone, JIRACHI_STAGE.heroFrom);
    const partnerFrom = stageMark(stone, JIRACHI_STAGE.partnerFrom);
    if (staged.hero) ctx.stage.place(staged.hero, heroFrom);
    if (staged.partner) ctx.stage.place(staged.partner, partnerFrom);
    scene.cameras.main.fadeIn(900, 0, 0, 0);
    const heroWalk = staged.hero?.walkTo(stageMark(stone, JIRACHI_STAGE.hero), 40);
    await staged.partner?.walkTo(stageMark(stone, JIRACHI_STAGE.partner), 40);
    await heroWalk;

    // The star: a glint high over the stone that drifts DOWN, slowly. Its
    // own light, so over the night's light map rather than in it.
    const starFrom = stageMark(stone, JIRACHI_STAGE.starFrom);
    const starTo = stageMark(stone, JIRACHI_STAGE.starTo);
    const star = scene.add
        .text(starFrom.x, starFrom.y, '✦', { fontSize: '12px', color: '#ffe680' })
        .setOrigin(0.5, 0.5)
        .setDepth(SQUARE_V5_LIGHT_MAP_DEPTH + 0.25);
    if (staged.partner) await director.emote(staged.partner.sprite, '!');
    staged.partner?.face('up');
    staged.hero?.face('up');
    await ctx.say(staged.lines(JIRACHI_WEEK_LINES.day1.sighting));
    await new Promise<void>(resolve =>
        scene.tweens.add({ targets: star, x: starTo.x, y: starTo.y, duration: 2600, ease: 'Sine.easeInOut', onComplete: () => resolve() }),
    );
    await director.sparkle({ x: stone.x, y: stone.y, displayHeight: 24 });
    star.destroy();
    const jirachi = await ctx.stage.spawn(JIRACHI.species, { ...stone }, { facing: 'down', depth: 40, footing: 'air' });
    staged.jirachi = jirachi;
    if (jirachi) {
        jirachi.setAlpha(0);
        jirachi.driver.setAsleep(true);
        await jirachi.fadeTo(1, 700);
        await director.emote(jirachi.sprite, 'z', 900, '#e8ecff');
    }

    const wakeLines = staged.lines(JIRACHI_WEEK_LINES.day1.wake);
    // "Fwaaaah… mm. Five more centuries." is said asleep; it wakes for the second line.
    await ctx.say([wakeLines[0]]);
    wake(staged, staged.hero?.position);
    await ctx.say([wakeLines[1]]);
    jirachi?.faceToward(staged.partner?.position ?? stone);
    await ctx.say(wakeLines.slice(2));
    await doze(ctx, staged);
    await closeAtStone(ctx, staged);
}

// ─── day 2: Kecleon's wish ───

/** Green Kecleon wishes his brother's half of the stall would close. Jirachi says no. */
async function playDay2(ctx: JirachiWeekContext): Promise<void> {
    ctx.setStationNpcVisible(KECLEON_STATION, false);
    try {
        const staged = await stageAtStone(ctx, { light: 'day', withHero: true, jirachi: true });
        const { stone } = staged;
        const from = ctx.npcAt(KECLEON_STATION) ?? { x: stone.x - 80, y: stone.y };
        // From behind his counter and back: his post (`StageFooting`).
        const kecleon = await ctx.stage.spawn(KECLEON.species, from, { depth: 40, footing: 'post' });
        ctx.scene.cameras.main.fadeIn(700, 0, 0, 0);
        await maybeLate(ctx, staged);
        await kecleon?.walkTo(stageMark(stone, JIRACHI_STAGE.kecleon));
        kecleon?.faceToward(stone);
        const ask = staged.lines(JIRACHI_WEEK_LINES.day2.ask);
        await ctx.say([ask[0]]);
        wake(staged, kecleon?.position);
        await ctx.say(ask.slice(1));
        // A long time.
        if (kecleon) await ctx.director.emote(kecleon.sprite, '…', 1400);
        await ctx.say(staged.lines(JIRACHI_WEEK_LINES.day2.again));
        await doze(ctx, staged);
        await ctx.say(staged.lines(JIRACHI_WEEK_LINES.day2.after));
        await kecleon?.walkTo(from);
        await closeAtStone(ctx, staged);
    } finally {
        ctx.setStationNpcVisible(KECLEON_STATION, true);
    }
}

// ─── day 3: Chime and the star ───

/**
 * Chime leaves the party post for a minute to see the famous star. Jirachi
 * wakes, looks at Chime, pulls a face, and goes back to sleep without a word.
 */
async function playDay3(ctx: JirachiWeekContext): Promise<void> {
    ctx.setStationNpcVisible(CHIME_STATION, false);
    try {
        const staged = await stageAtStone(ctx, { light: 'day', withHero: true, jirachi: true });
        const { stone } = staged;
        const from = ctx.npcAt(CHIME_STATION) ?? { x: stone.x + 80, y: stone.y };
        const chime = await ctx.stage.spawn(CHIMECHO.species, from, { depth: 40, footing: 'post' });
        ctx.scene.cameras.main.fadeIn(700, 0, 0, 0);
        await maybeLate(ctx, staged);
        await chime?.walkTo(stageMark(stone, JIRACHI_STAGE.chimecho));
        chime?.faceToward(stone);
        await ctx.say(staged.lines(JIRACHI_WEEK_LINES.day3.visit));
        // Jirachi wakes, looks, pulls a face; not a word.
        wake(staged, chime?.position);
        await ctx.director.wait(700);
        if (staged.jirachi) await ctx.director.emote(staged.jirachi.sprite, '💢', 900);
        await doze(ctx, staged);
        const after = staged.lines(JIRACHI_WEEK_LINES.day3.after);
        await ctx.say(after.slice(0, 2));
        await chime?.walkTo(from);
        ctx.setStationNpcVisible(CHIME_STATION, true);
        if (staged.hero) staged.partner?.faceToward(staged.hero.position);
        await ctx.say(after.slice(2));
        await closeAtStone(ctx, staged);
    } finally {
        ctx.setStationNpcVisible(CHIME_STATION, true);
    }
}

// ─── day 5: Whiscash's wish ───

/**
 * Whiscash climbs the hill (he does not, as a rule) to wish for the name of
 * a friend from his youth. Jirachi gives him the first letter only.
 */
async function playDay5(ctx: JirachiWeekContext): Promise<void> {
    const staged = await stageAtStone(ctx, { light: 'day', withHero: true, jirachi: true });
    const { stone } = staged;
    // Up the south road from the Landing.
    const from = whiscashFrom(stone, ctx.southRoad());
    const whiscash = await ctx.stage.spawn(WHISCASH.species, from, { facing: 'up', depth: 40, walkSpeed: 40 });
    ctx.scene.cameras.main.fadeIn(700, 0, 0, 0);
    await maybeLate(ctx, staged);
    await whiscash?.walkTo(stageMark(stone, JIRACHI_STAGE.whiscash));
    whiscash?.faceToward(stone);
    const lines = staged.lines(JIRACHI_WEEK_LINES.day5);
    await ctx.say(lines.slice(0, 2));
    wake(staged, whiscash?.position);
    await ctx.say(lines.slice(2, 4));
    if (whiscash) await ctx.director.sparkle(whiscash.sprite, 5, 14, 420);
    await ctx.say(lines.slice(4));
    await doze(ctx, staged);
    await whiscash?.walkTo(from);
    await closeAtStone(ctx, staged);
}

// ─── day 6: the Partner almost wishes ───

/**
 * Dusk, the Partner alone with Jirachi on the crossroads stone. The
 * confession, set up: Jirachi only ponders who opened a big door, but the
 * Partner asks for the hero's memories back, says losing them is their fault,
 * and tells the dozing star they know who it was (R51).
 */
async function playDay6(ctx: JirachiWeekContext): Promise<void> {
    const staged = await stageAtStone(ctx, { light: 'dusk', withHero: false, jirachi: true });
    const { stone } = staged;
    ctx.playScoreCue();
    // The Partner sits close, on the stone's rim.
    const rim = stageMark(stone, JIRACHI_STAGE.rimPartner);
    staged.partner?.sprite.setPosition(rim.x, rim.y);
    staged.partner?.shadow.setPosition(rim.x, rim.y);
    staged.partner?.faceToward(stone);
    ctx.scene.cameras.main.fadeIn(1100, 0, 0, 0);
    await ctx.director.wait(900);
    await maybeLate(ctx, staged);
    const ask = staged.lines(JIRACHI_WEEK_LINES.day6.ask);
    await ctx.say([ask[0]]);
    wake(staged, staged.partner?.position);
    await ctx.say(ask.slice(1));
    // A paw over the Partner's mouth.
    if (staged.jirachi) await staged.jirachi.walkTo(stageMark(stone, JIRACHI_STAGE.hush), 24);
    await ctx.say(staged.lines(JIRACHI_WEEK_LINES.day6.hush));
    await doze(ctx, staged);
    await closeAtStone(ctx, staged);
}

// ─── day 4 due: the festival push ───

/** Jirachi's line from the stone while day 4 is due, said awake for the push. */
export const FESTIVAL_PUSH_LINE = 'story.act2.jirachi.stone.festival';

/** The camera's way to the stone and back (ms); a cut under reduced motion. */
export const FESTIVAL_PUSH_PAN_MS = 600;

/** Portrait dex numbers, for `runStoryScene`'s pre-warm. */
export const FESTIVAL_PUSH_DEX_NOS: readonly number[] = [JIRACHI.dexNo];

/** What the push stages: Jirachi alone, asleep and awake. */
export const FESTIVAL_PUSH_ANIMATIONS: CutsceneAnimationDecl = [
    { species: JIRACHI.species, animations: [...CUTSCENE_WALK_ANIMATIONS, ...SLEEP_POSE_ANIMATIONS] },
];

/** What the push needs from the square. */
export interface FestivalPushContext {
    stage: Pick<CutsceneStage, 'spawn'>;
    director: {
        panTo(point: StagePoint, durationMs?: number): Promise<void>;
        emote(target: { x: number; y: number; displayHeight?: number }, glyph: string, holdMs?: number, color?: string): Promise<void>;
    };
    script: StoryScript;
    speciesName(species: string): string;
    say(lines: (string | StoryLine)[]): Promise<StoryTextResult>;
    /** Jirachi's spot on the crossroads stone (`SquareLayout.jirachiStone`). */
    stone(): StagePoint;
    /** The walker, where the camera goes home to. */
    playerSprite: StagePoint;
    reducedMotion(): boolean;
    /** Re-follow the walker. */
    restoreCamera(): void;
}

/**
 * Day 4 is due and unplayed: the camera goes to the stone, Jirachi stirs
 * where the sleeper lay, says the festival is tonight, and dozes off again;
 * then the camera goes home to the walker. No fade and no cast but Jirachi:
 * a pop-up in the middle of the square, not a scene. Played inside
 * `runStoryScene`, which hides the sleeper while its staged twin talks.
 * Under reduced motion both pans are cuts.
 */
export async function playFestivalPush(ctx: FestivalPushContext): Promise<void> {
    const stone = ctx.stone();
    const panMs = ctx.reducedMotion() ? 0 : FESTIVAL_PUSH_PAN_MS;
    const jirachiSays = ctx.script.as({ ...JIRACHI, name: ctx.speciesName(JIRACHI.species) });
    try {
        await bounded(ctx.director.panTo(stageMark(stone, JIRACHI_STAGE.camera), panMs));
        const jirachi = await ctx.stage.spawn(JIRACHI.species, { ...stone }, { facing: 'down', depth: 40, footing: 'air' });
        jirachi?.driver.setAsleep(false);
        if (jirachi) await bounded(ctx.director.emote(jirachi.sprite, '!'));
        await ctx.say([jirachiSays(FESTIVAL_PUSH_LINE)]);
        if (jirachi) {
            jirachi.driver.setAsleep(true);
            await bounded(ctx.director.emote(jirachi.sprite, 'z', 700, '#e8ecff'));
        }
    } finally {
        await bounded(ctx.director.panTo(ctx.playerSprite, panMs));
        ctx.restoreCamera();
    }
}
