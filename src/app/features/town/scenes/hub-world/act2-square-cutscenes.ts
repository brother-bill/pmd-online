// stage-audit: features/town/scenes/hub-world/square-reask-cutscene.spec.ts
import type { SheetWeatherSpec } from '../../../dungeon/config/weather-overlays.config';
import type { WeatherTextureRefs } from '../../../dungeon/lib/weather/weather-overlay';
import type Phaser from 'phaser';
import type { CutsceneDirector } from '../../../../shared/lib/cutscene-stage/cutscene-director';
import {
    stageDirection,
    type CutsceneAnimationDecl,
    type CutsceneStage,
    type StageActor,
    type StagePoint,
} from '../../../../shared/lib/cutscene-stage/cutscene-stage';
import { CUTSCENE_WALK_ANIMATIONS } from '../../../../shared/config/sprite-animation-sets';
import { spriteVariantFor } from '../../../../shared/lib/sprites/sprite-variant';
import type { Direction8 } from '../../../../shared/types/grid';
import type {
    StoryLine,
    StoryTextResult,
} from '../../../story/ui/dialog/story-text-dialog/story-text-dialog.component';
import type { StoryScript } from '../../../story/lib/story-script';
import { storyMapCues, type StoryMapStage } from '../../lib/story-map/story-map';
import type { StashLabelsStage } from '../../lib/stash-labels/stash-labels';
import { STORY_MAP_STEPS } from '../../lib/story-map/story-map-views';
import { cueLines } from './line-cues';
import { castLines, lightScene, sceneLine, type SceneCastMember, type SceneLine } from '../../../story/scenes/story-staging';

/**
 * Act 2's square scenes, Movements 0 and 2 (doc 68 §2.2, §2.4):
 *
 * - A2-0b "Team Alakazam, again": they walk in by the gate, not in a flash.
 * - A2-2c Team Rascal's heist: night, rain, the gang crosses the square with
 *   Latias's Soul Dew, and Chime is first on the scene.
 * - The chase offer: the heist ends on "after them?", and a square entry
 *   after a "later" asks again, until the team goes (`act2.rascal-chase`).
 *   The Partner asks it in person, beside the walker (`playSquareReask`,
 *   which Act 3's climb offer shares).
 *
 * Every line is a key in `ACT2_SQUARE_LINES`, which the story browser's
 * Script tab imports rather than copies. Stage directions live in the play
 * functions; the Script tab adds them.
 */

export const ACT2_SQUARE_CAST = {
    alakazam: { species: 'Alakazam', dexNo: 65 },
    charizard: { species: 'Charizard', dexNo: 6 },
    tyranitar: { species: 'Tyranitar', dexNo: 248 },
    sableye: { species: 'Sableye', dexNo: 302 },
    zangoose: { species: 'Zangoose', dexNo: 335 },
    nib: { species: 'Shuppet', dexNo: 353, name: 'Nib' },
    chime: { species: 'Chimecho', dexNo: 358, name: 'Chime' },
} as const satisfies Record<string, SceneCastMember>;

/** Chime keeps the square's party post (`square-stations.ts`). */
export const CHIME_POST_STATION = 'party';

const alakazam = sceneLine('alakazam');
const charizard = sceneLine('charizard');
const tyranitar = sceneLine('tyranitar');
const sableye = sceneLine('sableye');
const zangoose = sceneLine('zangoose');
const nib = sceneLine('nib');
const chime = sceneLine('chime');
const partner = sceneLine('partner');
const hero = sceneLine('hero');
const narrator = sceneLine('narrator');

/** The chase choice, asked by the Partner at the end of the heist and on a later square entry. */
export const RASCAL_CHASE_CHOICE = {
    id: 'rascal-chase-now',
    heistPrompt: 'story.act2.rascal.heist.chase.ask',
    offerPrompt: 'story.act2.rascal.offer.ask',
    options: ['go', 'later'] as const,
} as const;
export type RascalChaseAnswer = (typeof RASCAL_CHASE_CHOICE.options)[number];

export const ACT2_SQUARE_LINES = {
    teamAlakazam: {
        // R46: Alakazam speaks to the hero's team from his first line, and
        // says why Team Alakazam came: to see who made the sea answer.
        arrive: [
            alakazam('story.act2.alakazam.1'),
            charizard('story.act2.alakazam.2', 'Angry'),
            tyranitar('story.act2.alakazam.3'),
            charizard('story.act2.alakazam.4', 'Angry'),
            partner('story.act2.alakazam.4b', 'Surprised'),
            alakazam('story.act2.alakazam.4c'),
        ],
        map: [
            alakazam('story.act2.alakazam.5'),
            // The map on screen (owner playtest 2026-11-29): the Partner sees
            // how much of it is gray, and says so.
            partner('story.act2.alakazam.5b', 'Surprised'),
            alakazam('story.act2.alakazam.6'),
            alakazam('story.act2.alakazam.6b'),
            charizard('story.act2.alakazam.7', 'Happy'),
        ],
        orders: [
            alakazam('story.act2.alakazam.7b'),
            alakazam('story.act2.alakazam.8'),
            alakazam('story.act2.alakazam.8b'),
            alakazam('story.act2.alakazam.9'),
            charizard('story.act2.alakazam.10', 'Angry'),
            alakazam('story.act2.alakazam.11'),
            // The two places said back, so the player leaves knowing where to go.
            hero('story.act2.alakazam.11b'),
        ],
        /** After they leave: the Charter's new row, and the Partner not looking at it. */
        after: [narrator('story.act2.alakazam.after.1'), narrator('story.act2.alakazam.after.2')],
    },
    heist: {
        open: [narrator('story.act2.rascal.heist.open.1')],
        cross: [
            sableye('story.act2.rascal.heist.cross.1', 'Happy'),
            zangoose('story.act2.rascal.heist.cross.2', 'Worried'),
            zangoose('story.act2.rascal.heist.cross.3', 'Sad'),
            sableye('story.act2.rascal.heist.cross.4', 'Angry'),
        ],
        seen: [
            narrator('story.act2.rascal.heist.seen.1'),
            nib('story.act2.rascal.heist.seen.2'),
            sableye('story.act2.rascal.heist.seen.3'),
            partner('story.act2.rascal.heist.seen.4', 'Angry'),
            sableye('story.act2.rascal.heist.seen.5', 'Joyous'),
        ],
        chime: [
            chime('story.act2.rascal.heist.chime.1', 'Worried'),
            partner('story.act2.rascal.heist.chime.2', 'Surprised'),
            chime('story.act2.rascal.heist.chime.3'),
            hero('story.act2.rascal.heist.chime.4'),
        ],
        go: [partner('story.act2.rascal.heist.go.1', 'Determined')],
        // R74: the "later" says where the chase waits, so it is not lost.
        later: [partner('story.act2.rascal.heist.later.1', 'Sad'), partner('story.act2.rascal.heist.later.2')],
    },
    offer: {
        go: [partner('story.act2.rascal.offer.go.1', 'Determined')],
        later: [partner('story.act2.rascal.offer.later.1'), partner('story.act2.rascal.offer.later.2')],
        /** A party in the square: the chase is solo (doc 68 §3.2). */
        company: [partner('story.act2.rascal.offer.company.1')],
    },
} as const satisfies Record<string, Record<string, readonly SceneLine[]>>;

/** Everything Act 2's square scenes need from the hub scene. */
export interface Act2SquareContext {
    scene: Phaser.Scene;
    stage: CutsceneStage;
    director: CutsceneDirector;
    script: StoryScript;
    speciesName(species: string): string;
    say(lines: (string | StoryLine)[]): Promise<StoryTextResult>;
    waypoint(name: 'gate' | 'spawn', dx?: number, dy?: number): StagePoint;
    npcAt(stationKey: string): StagePoint | null;
    /**
     * Where any station stands, manned or not (the job board has no keeper,
     * so `npcAt` has no answer for it); null when the map has none. A context
     * without it stages nothing at an unmanned station.
     */
    stationAt?(stationKey: string): StagePoint | null;
    playerSprite: { x: number; y: number; displayHeight?: number };
    /** Turn the walker (`HubWorldPlayer.face`). A context without it leaves the walker as it stands. */
    facePlayer?(direction: Direction8): void;
    /**
     * Where a road leaves the square: its landing (`SquareRoad.returnSpawn`),
     * null when the map has no such road.
     */
    roadAt?(name: 'north' | 'south'): StagePoint | null;
    reducedMotion(): boolean;
    /** Hide the walker while a scene stages the hero (or puts them off stage); the scene shows them again. */
    setPlayerVisible(visible: boolean): void;
    /** One sound (any `sound/battle` key). */
    playSfx(key: string): void;
    /** Jirachi's stone (`SquareLayout.jirachiStone`). */
    stone(): StagePoint;
    /** The square's hill: the map's `hill` anchor, else the layout's `hillPoint`. */
    hill(): StagePoint;
    playSting(): void;
    /**
     * The beat's music cue (`story-score.config.ts`): the row's `cue`, or its
     * opening track when it has no cue (already playing, so nothing changes).
     */
    playScoreCue(): void;
    /**
     * The beat's opening track again, after its cue took over (a `track`
     * row; nothing otherwise): A3-2a's hold, once the door is shut. Absent
     * (a spec's stand-in), nothing plays.
     */
    playScoreOpening?(): void;
    /** Fade the music out (A3-2a: the evening song stops mid-phrase). Absent, nothing stops. */
    stopMusic?(fadeMs: number): void;
    restoreTheme(): void;
    restoreCamera(): void;
    /**
     * A dungeon sky's art (`ensureWeatherTexture` over the scene's sheet
     * loader), for weather drawn over a painting (A3-7e's blizzard,
     * `summit-blizzard.ts`). A context without it draws no sky.
     */
    weatherSky?(spec: SheetWeatherSpec): Promise<WeatherTextureRefs | null>;
    /**
     * The map on screen (`story-map.ts`): a scene cues a view as a line comes
     * up and takes it down a few lines on; the dialogue goes on over it. The
     * story host takes it down when the scene ends. Absent (a spec's stand-in
     * context), the scene plays without it.
     */
    map?: StoryMapStage;
    /**
     * Nib's stash labels on screen (`stash-labels.ts`, doc 70 §14 item 7):
     * A3-3b puts them up for its labels and singles out each as it is read,
     * and A3-4a for Nib's look along the shelves. The story host takes the
     * panel down when the scene ends. Absent (a spec's stand-in context), the
     * labels are the narrator's lines alone.
     */
    stash?: StashLabelsStage;
}

export const ACT2_SQUARE_DEX_NOS = Object.values(ACT2_SQUARE_CAST).map(member => member.dexNo);

const TEAM = [ACT2_SQUARE_CAST.alakazam, ACT2_SQUARE_CAST.charizard, ACT2_SQUARE_CAST.tyranitar];
const GANG = [ACT2_SQUARE_CAST.sableye, ACT2_SQUARE_CAST.zangoose, ACT2_SQUARE_CAST.nib];

/** The staged cast per scene (Chime is the post's own NPC, never staged). */
export function act2SquareAnimations(scene: 'teamAlakazam' | 'heist'): CutsceneAnimationDecl {
    const cast = scene === 'teamAlakazam' ? TEAM : GANG;
    return cast.map(member => ({ species: member.species, animations: CUTSCENE_WALK_ANIMATIONS }));
}

function linesFor(ctx: Act2SquareContext): (table: readonly SceneLine[]) => StoryLine[] {
    return castLines(ctx.script, ACT2_SQUARE_CAST, ctx.speciesName);
}

/**
 * A2-0b: Team Alakazam walk in by the gate (not in a flash: they flew
 * through the night), say their piece to the hero and leave the same way.
 * Alakazam talks to the hero's team, not to his own (owner R46): they came
 * to see who made the sea answer, and he has a task for them. The scene
 * that sends the team to Mt. Faraway and the Spine of the Sky, and lists
 * the Old Well on the Charter.
 */
export async function playTeamAlakazamAgain(ctx: Act2SquareContext): Promise<void> {
    const { stage, director } = ctx;
    const lines = linesFor(ctx);
    // The map on screen: up on the lines that talk about it (`STORY_MAP_STEPS`).
    const say = (table: readonly SceneLine[]) => cueLines(lines(table), storyMapCues(ctx.map, table, STORY_MAP_STEPS.teamAlakazam));
    const L = ACT2_SQUARE_LINES.teamAlakazam;
    const gate = ctx.waypoint('gate', 0, 24);
    const leader = await stage.spawn(TEAM[0].species, gate, { facing: 'down', depth: 40 });
    const wing = await stage.spawn(TEAM[1].species, { x: gate.x - 40, y: gate.y }, { facing: 'down', depth: 40 });
    const anchor = await stage.spawn(TEAM[2].species, { x: gate.x + 40, y: gate.y }, { facing: 'down', depth: 40 });
    try {
        if (!leader) {
            await ctx.say(say([...L.arrive, ...L.map, ...L.orders, ...L.after]));
            return;
        }
        ctx.playSting();
        await director.panTo(gate, 500);
        const meet = { x: (gate.x + ctx.playerSprite.x) / 2, y: (gate.y + ctx.playerSprite.y) / 2 };
        void wing?.walkTo({ x: meet.x - 40, y: meet.y - 6 });
        void anchor?.walkTo({ x: meet.x + 40, y: meet.y - 6 });
        await leader.walkTo(meet);
        for (const actor of [leader, wing, anchor]) actor?.faceToward(ctx.playerSprite);
        await ctx.say(say(L.arrive));
        // The spoon, turned over: he looks away while he says the part that matters.
        leader.faceToward({ x: meet.x, y: meet.y + 400 });
        await ctx.say(say(L.map));
        leader.faceToward(ctx.playerSprite);
        await ctx.say(say(L.orders));
        // Out the way they came, at a walk.
        await Promise.all([
            leader.walkTo(gate),
            wing?.walkTo({ x: gate.x - 40, y: gate.y }) ?? Promise.resolve(),
            anchor?.walkTo({ x: gate.x + 40, y: gate.y }) ?? Promise.resolve(),
        ]);
        await Promise.all([leader, wing, anchor].map(actor => actor?.fadeTo(0, 400) ?? Promise.resolve()));
        await ctx.say(say(L.after));
    } finally {
        stage.destroyAll();
        ctx.restoreTheme();
        ctx.restoreCamera();
    }
}

/**
 * A2-2c: the night after Pitfall Valley, in the rain. The gang crosses the
 * square from the Guild Grounds road with the Soul Dew; Zangoose apologises
 * to the furniture, Nib watches the hero, Sableye says the wire ("something
 * people would miss"), and Chime, at its post as always, already knows what
 * was taken (the clue, doc 68 §1.1). Ends on the chase choice.
 */
export async function playRascalHeist(ctx: Act2SquareContext): Promise<RascalChaseAnswer> {
    const { stage, director } = ctx;
    const say = linesFor(ctx);
    const L = ACT2_SQUARE_LINES.heist;
    const light = lightScene(ctx.scene, 'night', { rain: true, reducedMotion: ctx.reducedMotion() });
    ctx.playScoreCue();
    const gate = ctx.waypoint('gate', 0, 24);
    const from = { x: ctx.playerSprite.x - 200, y: ctx.playerSprite.y + 30 };
    const actors: (StageActor | null)[] = [];
    try {
        await ctx.say(say(L.open));
        for (const [i, member] of GANG.entries()) {
            actors.push(await stage.spawn(member.species, { x: from.x - i * 30, y: from.y + (i % 2) * 12 }, { facing: 'right', depth: 40 }));
        }
        const [boss, muscle, small] = actors;
        const mid = { x: ctx.playerSprite.x, y: ctx.playerSprite.y + 60 };
        if (boss) {
            void muscle?.walkTo({ x: mid.x - 34, y: mid.y });
            void small?.walkTo({ x: mid.x - 64, y: mid.y + 10 });
            await boss.walkTo(mid);
        }
        await ctx.say(say(L.cross));
        // Nib has been looking at the hero the whole time.
        if (small) {
            small.faceToward(ctx.playerSprite);
            await director.emote(small.sprite, '…', 900);
        }
        if (boss) {
            await director.exclaim(boss.sprite);
            boss.faceToward(ctx.playerSprite);
        }
        await ctx.say(say(L.seen));
        // Gone toward the gate and the back lanes beyond it.
        await Promise.all(
            actors.map((actor, i) => actor?.walkTo({ x: gate.x + (i - 1) * 20, y: gate.y }) ?? Promise.resolve()),
        );
        await Promise.all(actors.map(actor => actor?.fadeTo(0, 300) ?? Promise.resolve()));
        // Chime, first on the scene: from its post.
        const post = ctx.npcAt(CHIME_POST_STATION);
        if (post) await director.emote(post, '!', 700);
        await ctx.say(say(L.chime));
        const answer = await askChase(ctx, RASCAL_CHASE_CHOICE.heistPrompt);
        await ctx.say(say(answer === 'go' ? L.go : L.later));
        return answer;
    } finally {
        light.destroy();
        stage.destroyAll();
        ctx.restoreTheme();
        ctx.restoreCamera();
    }
}

/**
 * A square entry after a "later": the Partner asks again, beside the walker
 * (`playSquareReask`), and the way out is the gate. In a party the chase is
 * solo, so the Partner says that instead and nothing is asked.
 */
export async function playRascalChaseOffer(ctx: Act2SquareContext, opts: { company?: boolean } = {}): Promise<RascalChaseAnswer> {
    const say = linesFor(ctx);
    const L = ACT2_SQUARE_LINES.offer;
    return playSquareReask(ctx, {
        ask: () => askChase(ctx, RASCAL_CHASE_CHOICE.offerPrompt),
        lines: { go: say(L.go), later: say(L.later), company: say(L.company) },
        leaveToward: ctx.waypoint('gate'),
        company: opts.company ?? false,
    });
}

async function askChase(ctx: Act2SquareContext, promptKey: string): Promise<RascalChaseAnswer> {
    const result = await ctx.say([
        ctx.script.choice(RASCAL_CHASE_CHOICE.id, promptKey, [...RASCAL_CHASE_CHOICE.options], ctx.script.cast.partner, 'Determined'),
    ]);
    // A teardown that closes the box without an answer is a "later": the
    // chase is never started on nobody's say-so.
    return result[RASCAL_CHASE_CHOICE.id] === 'go' ? 'go' : 'later';
}

/** A square re-ask's marks, from the walker (map px): where the Partner stands, and how far it steps toward the way out on a "go". */
export const SQUARE_REASK_MARKS = {
    partner: { x: 24, y: 0 },
    goStepPx: 16,
} as const;

/** The two answers every square re-ask takes. */
export type SquareReaskAnswer = 'go' | 'later';

/** One square re-ask (`playSquareReask`): the choice box, the lines after it, and where the team would leave by. */
export interface SquareReask {
    /** Show the Partner's choice box; closed without an answer is a "later". */
    ask(): Promise<SquareReaskAnswer>;
    /** Already resolved against the scene's cast. `company` is said in place of the ask. */
    lines: { go: StoryLine[]; later: StoryLine[]; company: StoryLine[] };
    /** The way out a "go" takes: the gate, a road's landing. */
    leaveToward: StagePoint;
    /** A party in the square: the run is solo, so the Partner says so and nothing is asked. */
    company: boolean;
}

/** What a square re-ask loads before it stages (`CutsceneStage.ensureLoaded`): the Partner's idle and its step. */
export function squareReaskAnimations(script: StoryScript): CutsceneAnimationDecl {
    return [{ species: script.cast.partner.species, animations: CUTSCENE_WALK_ANIMATIONS }];
}

/**
 * A choice the square asks again on a later entry (the chase, the climb):
 * the Partner, off stage until now, stands beside the walker and the two
 * turn to each other for it.
 *
 * - `go`: both face the way out, the Partner a step along it, and a '!' over
 *   the Partner.
 * - `later`: a '…' over the Partner.
 * - `company`: the Partner says the party line, turned to the hero, and the
 *   answer is a "later", so nothing starts.
 *
 * Under reduced motion nobody walks: the Partner turns where it stands. A
 * Partner whose sprite does not load leaves the lines to play alone. The
 * Partner is struck at the end, however the scene ends.
 */
export async function playSquareReask(ctx: Act2SquareContext, reask: SquareReask): Promise<SquareReaskAnswer> {
    const { stage, director, script } = ctx;
    const still = ctx.reducedMotion();
    const walker = { x: ctx.playerSprite.x, y: ctx.playerSprite.y };
    let partner: StageActor | null = null;
    try {
        await stage.ensureLoaded(squareReaskAnimations(script));
        const member = script.cast.partner;
        partner = await stage.spawn(
            member.species,
            { x: walker.x + SQUARE_REASK_MARKS.partner.x, y: walker.y + SQUARE_REASK_MARKS.partner.y },
            { facing: 'left', depth: 40, variant: spriteVariantFor(member) },
        );
        if (partner) {
            partner.faceToward(walker);
            ctx.facePlayer?.(stageDirection(partner.position.x - walker.x, partner.position.y - walker.y));
        }
        if (reask.company) {
            await ctx.say(reask.lines.company);
            return 'later';
        }
        const answer = await reask.ask();
        if (answer === 'go') {
            const out = reask.leaveToward;
            ctx.facePlayer?.(stageDirection(out.x - walker.x, out.y - walker.y));
            if (partner) {
                const from = partner.position;
                const distance = Math.hypot(out.x - from.x, out.y - from.y);
                if (!still && distance > SQUARE_REASK_MARKS.goStepPx) {
                    const step = SQUARE_REASK_MARKS.goStepPx / distance;
                    await partner.walkTo({ x: from.x + (out.x - from.x) * step, y: from.y + (out.y - from.y) * step });
                }
                partner.faceToward(out);
                await director.emote(partner.sprite, '!', 700);
            }
        } else if (partner) {
            await director.emote(partner.sprite, '…', 900);
        }
        await ctx.say(answer === 'go' ? reask.lines.go : reask.lines.later);
        return answer;
    } finally {
        if (partner) stage.remove(partner);
    }
}
