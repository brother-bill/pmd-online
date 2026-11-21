import type Phaser from 'phaser';
import type { CutsceneDirector } from '../../../../shared/lib/cutscene-stage/cutscene-director';
import type {
    CutsceneAnimationDecl,
    CutsceneStage,
    StageActor,
    StagePoint,
} from '../../../../shared/lib/cutscene-stage/cutscene-stage';
import { CUTSCENE_WALK_ANIMATIONS } from '../../../../shared/config/sprite-animation-sets';
import type {
    StoryLine,
    StoryTextResult,
} from '../../../story/ui/dialog/story-text-dialog/story-text-dialog.component';
import type { StoryScript } from '../../../story/lib/story-script';
import { castLines, lightScene, sceneLine, type SceneCastMember, type SceneLine } from '../../../story/scenes/story-staging';

/**
 * Act 2's square scenes, Movements 0 and 2 (doc 68 §2.2, §2.4):
 *
 * - A2-0b "Team Alakazam, again": they walk in by the gate, not in a flash.
 * - A2-2c Team Rascal's heist: night, rain, the gang crosses the square with
 *   Latias's Soul Dew, and Chime is first on the scene.
 * - The chase offer: the heist ends on "after them?", and a square entry
 *   after a "later" asks again, until the team goes (`act2.rascal-chase`).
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
        arrive: [
            alakazam('story.act2.alakazam.1'),
            charizard('story.act2.alakazam.2', 'Angry'),
            tyranitar('story.act2.alakazam.3'),
            charizard('story.act2.alakazam.4', 'Angry'),
        ],
        map: [
            alakazam('story.act2.alakazam.5'),
            alakazam('story.act2.alakazam.6'),
            charizard('story.act2.alakazam.7', 'Happy'),
        ],
        orders: [
            alakazam('story.act2.alakazam.8'),
            alakazam('story.act2.alakazam.9'),
            charizard('story.act2.alakazam.10', 'Angry'),
            alakazam('story.act2.alakazam.11'),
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
        later: [partner('story.act2.rascal.heist.later.1', 'Sad')],
    },
    offer: {
        go: [partner('story.act2.rascal.offer.go.1', 'Determined')],
        later: [partner('story.act2.rascal.offer.later.1')],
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
    playNightTheme(): void;
    restoreTheme(): void;
    restoreCamera(): void;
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
 * The scene that sends the team to Mt. Faraway and the Spine of the Sky.
 */
export async function playTeamAlakazamAgain(ctx: Act2SquareContext): Promise<void> {
    const { stage, director } = ctx;
    const say = linesFor(ctx);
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
    ctx.playNightTheme();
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

/** A square entry after a "later": the Partner asks again. */
export async function playRascalChaseOffer(ctx: Act2SquareContext): Promise<RascalChaseAnswer> {
    const say = linesFor(ctx);
    const answer = await askChase(ctx, RASCAL_CHASE_CHOICE.offerPrompt);
    await ctx.say(say(answer === 'go' ? ACT2_SQUARE_LINES.offer.go : ACT2_SQUARE_LINES.offer.later));
    return answer;
}

async function askChase(ctx: Act2SquareContext, promptKey: string): Promise<RascalChaseAnswer> {
    const result = await ctx.say([
        ctx.script.choice(RASCAL_CHASE_CHOICE.id, promptKey, [...RASCAL_CHASE_CHOICE.options], ctx.script.cast.partner, 'Determined'),
    ]);
    // A teardown that closes the box without an answer is a "later": the
    // chase is never started on nobody's say-so.
    return result[RASCAL_CHASE_CHOICE.id] === 'go' ? 'go' : 'later';
}
