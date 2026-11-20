import type { BossEncounterContext, CutsceneActor, CutsceneBody } from './boss-cutscene';
import type { StoryLine, StoryTextResult } from '../../story/ui/dialog/story-text-dialog/story-text-dialog.component';
import type { StorySpeakerInfo } from '../../story/lib/story-script';
import { BOSS_CUTSCENE_BGM } from '../../../shared/config/music-registry';
import { bounded } from '../../../core/scenes/base/camera-fade';
import { overBackdrop, placeStoryActor, placeStoryProp, loadStoryProp, storyPropTextureKey, type StoryBackdrop, type StoryProp } from '../../story/scenes/story-backdrops';
import type { BackdropPoint, HeldBlack } from '../../story/scenes/story-staging';
import { stageDirection } from '../../../shared/lib/cutscene-stage/cutscene-stage';
import { dungeonActorDepth } from '../../../shared/lib/pokemon-sprite/dungeon-depth';
import { playOneShot } from '../../../shared/lib/cutscene-stage/one-shot';
import { prefersReducedMotion } from '../../../shared/lib/motion/reduced-motion';
import { BALANCE } from '../../../shared/config/balance.config';
import { tileToWorld } from '../../../shared/config/dungeon-grid/dungeon.config';
import type { Direction8, GridPosition } from '../../../shared/types/grid';

/**
 * The Keeper scene (doc 13 §11 "Keeper moods", doc 61 §5 item 15, owner
 * 2026-11-03: "legendaries/boss dungeons all got their own lines; only use
 * the template for anything unimplemented").
 *
 * A Keeper scene is DATA: a mood (how the Keeper arrives and how the room
 * sounds), lines (some only when the save remembers something), at most one
 * choice that adds dialog, and an outro. The staging lives here once, so a
 * new Keeper is a table row and a block of i18n keys, never a new script.
 * The bespoke scenes (Mewtwo, Lugia, Moltres, Articuno, Mew) keep their own
 * files: they each do one thing nothing else does.
 *
 * Every scene a Keeper plays the SECOND time is a Keeper scene too (the
 * recognition rule): a Keeper who met you says so.
 */

/** How the Keeper arrives, and what the room sounds like when it does. */
export type KeeperMood =
    /** Thunderclap entrance: flash, shake, roar. Zapdos. */
    | 'loud'
    /** Dashes in from off the arena's edge. Raikou. */
    | 'swift'
    /** The music dies; it fades in already there. Entei, Mewtwo's register. */
    | 'solemn'
    /** No music change, no flash: it is simply waiting. Suicune, Articuno. */
    | 'calm'
    /** Pops in with a sparkle. Mew. */
    | 'playful'
    /**
     * Was there all along, invisible: it shimmers into view with no flash
     * and no change of music. Ogerpon (doc 71). Latias was the first, until
     * the owner made her visible (2026-11-06, doc 68 §2.4).
     */
    | 'unseen';

/**
 * Who speaks a line. `keeper` is the dungeon's guardian; `cast:<id>` is one
 * of the scene's other speakers (`KeeperSceneSpec.cast`): an interrupting
 * Keeper, a sibling, a gang.
 */
export type KeeperSpeaker = 'keeper' | 'hero' | 'partner' | 'narrator' | `cast:${string}`;

export interface KeeperLine {
    who: KeeperSpeaker;
    key: string;
    emotion?: string;
}

/**
 * A second (or third) speaker on the Keeper's stage (doc 68 §3.2 item 3,
 * "two-Keeper staging"): Raikou bursting in on Ho-Oh, Latias reaching her
 * brother first, Team Rascal's three. A cast member speaks through
 * `who: 'cast:<id>'` and is staged either from the start (`present`) or by
 * an `{ enter: id }` direction in a block, so a conditional entrance is a
 * `KeeperVariant` around the direction.
 */
export interface KeeperCastMember {
    id: string;
    species: string;
    dexNo: number;
    /** Display name when it is not the species ('Nib'); the species otherwise. */
    name?: string;
    /** Where it stands, in tiles from the Keeper's own tile. */
    offset: { x: number; y: number };
    /** On stage with the Keeper from its arrival (and again for the outro). */
    present?: boolean;
}

/**
 * A stage direction inside a block: a cast member arrives, or goes.
 * `{ leave: 'keeper' }` takes the Keeper itself off (Team Rascal's smoke).
 *
 * Calyrex's crossing (doc 71 A4-1b) added three more, each a block-local
 * effect:
 * - `{ black: true }` cuts to a black screen (the cold open's narrated
 *   black, A1-1) and `{ black: false }` brings the room back; a block that
 *   ends still black is lifted at its end, so a scene can never strand a
 *   player on black.
 * - `{ pause: ms }` holds a silence with no box ("a long silence, 4
 *   seconds").
 * - `{ prompt: key }` asks a one-option prompt ("Show me."): the party
 *   answers it, nothing is recorded. The option is `<key>-opt.go`.
 */
export type KeeperDirection =
    | { enter: string }
    | { leave: string }
    | { black: boolean; backdrop?: StoryBackdrop }
    | KeeperPropDirection
    | { cameo: KeeperCameo }
    | { pause: number }
    | { prompt: string }
    | KeeperCueDirection
    | KeeperStagingDirection;

/**
 * Who a staging direction moves or points at: `keeper`, `hero`, `partner`,
 * or a cast member by its `id` (`KeeperCastMember.id`, never `cast:<id>`).
 * A body that is not on stage (a cast member not entered yet, a Partner a
 * co-op run does not field) is skipped: the scene says its lines anyway.
 */
export type KeeperActorId = 'keeper' | 'hero' | 'partner' | (string & {});

/** Where a `{ face }` turns: a direction, or toward one of the three leads. */
export type KeeperFaceTarget = Direction8 | 'hero' | 'partner' | 'keeper';

/**
 * The runner's in-dialogue directions (the dungeon side's shared contract):
 * each closes the open box batch like every direction, plays, and the next
 * line opens a new one.
 *
 * - `{ walk: id, to }` walks a body to a tile, `to` an offset in tiles from
 *   the Keeper's own tile (as `KeeperCastMember.offset` is). Under Reduce
 *   motion it stands there at once, facing the way it would have walked.
 * - `{ face: id, to }` turns a body to a direction, or toward the Keeper,
 *   the hero or the Partner.
 * - `{ emote: id, glyph }` pops a glyph over a body ('!', '?', '…', '♪').
 * - `{ pan: id }` eases the camera onto a body (a cut under Reduce motion).
 *   It is block-local like `{ black }`: the block's end hands the camera
 *   back to the scene's framing.
 * - `{ shake }` rumbles the camera, `light` (the swift mood's) or `heavy`
 *   (the loud mood's). Dropped entirely under Reduce motion.
 * - `{ flash }` flashes the screen white once or twice (two at most, WCAG
 *   2.3.1's three flashes a second).
 * - `{ anim: id, name, fallback? }` plays one animation once (`Nod`,
 *   `Hop`, `Pose`) and stands the body back at rest. A species whose sprite
 *   manifest lacks `name` plays `fallback`, and with neither it stays at
 *   rest. Every name is declared up front (`keeperSceneAnimations` in
 *   `cutscene-assets.ts`), so no sprite is ever loaded whole for it.
 *
 * Every one is this client's own presentation: nothing goes on the wire,
 * nothing waits on a teammate, and each is `bounded`, so a party's readers
 * (`waitForBossReaders`) and votes see the same scene with or without them.
 * A walk moves the hero and the Partner for real (the boss floor resyncs
 * the grid when the scene ends, as it does after the walk-in).
 */
export type KeeperStagingDirection =
    | { walk: KeeperActorId; to: { x: number; y: number } }
    | { face: KeeperActorId; to: KeeperFaceTarget }
    | { emote: KeeperActorId; glyph: string }
    | { pan: KeeperActorId }
    | { shake: 'light' | 'heavy' }
    | { flash: 1 | 2 }
    | { anim: KeeperActorId; name: string; fallback?: string };

/** The keys `isKeeperDirection` reads a direction by, one per kind. */
const KEEPER_DIRECTION_KEYS = [
    'enter', 'leave', 'black', 'pause', 'prompt', 'prop', 'cameo', 'white', 'music', 'sfx',
    'walk', 'face', 'emote', 'pan', 'shake', 'flash', 'anim',
] as const;

/**
 * Pecharunt's finale (doc 71 A4-5c, A4-5d) added three cues, each
 * block-local like `{ black }`:
 * - `{ white: true }` fades the room to white and `{ white: false }` brings
 *   it back (the hero going bright, not grey: the crossing reversing); a
 *   block that ends still white is brought back at its end.
 * - `{ music: track }` crossfades to a track (`music-registry.ts` paths);
 *   `{ music: null }` fades the music out.
 * - `{ sfx: key }` plays one sound (any `sound/battle` key): the bell.
 */
export type KeeperCueDirection = { white: boolean } | { music: string | null } | { sfx: string };

/**
 * Art pass 2 (2026-11-04) gave `{ black }` a painting and added two more,
 * all block-local:
 * - `{ black: true, backdrop }` shows a story painting in the black
 *   (`story-backdrops.ts`): Giratina's inverted world, the guild for the
 *   credits, Mt. Faraway's sea. A painting that has not loaded is plain
 *   black, as before.
 * - `{ prop }` lays a staged object down for the rest of the block: on the
 *   painting at `at` (painting pixels) while one shows, else in the room a
 *   step in front of the Keeper (`'keeper'`, the default: Calyrex's table,
 *   Ogerpon's bush), a step ahead of the hero once the Keeper has gone (a
 *   mask left where its friend stood), or over the hero's head (`'hero'`:
 *   the Stellar Lamp, given). It goes at the block's end (the team picks it
 *   up).
 * - `{ cameo }` pins a species' sprite over the painting (Lugia, far below
 *   over the sea), gliding to `to` over `ms` when given. Nothing on plain
 *   black.
 */
export interface KeeperPropDirection {
    prop: StoryProp;
    at?: 'keeper' | 'hero' | BackdropPoint;
    angle?: number;
}

export interface KeeperCameo {
    species: string;
    at: BackdropPoint;
    to?: BackdropPoint;
    ms?: number;
    /** Times the painting's scale (1: the sprite's pixels match the painting's). */
    scale?: number;
}

/** The one option of a `{ prompt }` direction. */
export const KEEPER_PROMPT_OPTION = 'go';

/** What a save can remember, read once before the scene starts. */
export type KeeperCondition =
    | { choice: string; is: string }
    | { flag: string }
    | { beat: string }
    | { cleared: string }
    /** Every one of these (Ho-Oh: the team met all three beasts). */
    | { all: readonly KeeperCondition[] };

/** What a block holds besides variants: a line, or a stage direction. */
export type KeeperBeat = KeeperLine | KeeperDirection;

/** Lines (and directions) that play only when the save remembers something. */
export interface KeeperVariant {
    when: KeeperCondition;
    lines: KeeperBeat[];
    otherwise?: KeeperBeat[];
}

export type KeeperBlock = (KeeperBeat | KeeperVariant)[];

export function isKeeperDirection(entry: KeeperBeat | KeeperVariant): entry is KeeperDirection {
    return KEEPER_DIRECTION_KEYS.some(key => key in entry);
}

/** Is this direction one of the runner's staging directions (`KeeperStagingDirection`)? */
export function isKeeperStagingDirection(entry: KeeperDirection): entry is KeeperStagingDirection {
    return 'walk' in entry || 'face' in entry || 'emote' in entry || 'pan' in entry || 'shake' in entry || 'flash' in entry || 'anim' in entry;
}

export function isKeeperVariant(entry: KeeperBeat | KeeperVariant): entry is KeeperVariant {
    return 'when' in entry;
}

/**
 * One choice per scene, at most (doc 13 §8 tone choice): the Keeper asks,
 * the party answers, and the reply is a few more lines, never a route.
 */
export interface KeeperChoice {
    /** Story choice id; recorded so a later scene can read it. */
    id: string;
    /** Prompt key; options live under `<promptKey>-opt.<option>`. */
    promptKey: string;
    /** Who asks. Defaults to the Keeper. */
    asker?: KeeperSpeaker;
    options: readonly string[];
    /** The reply to each option: lines, and the staging directions between them (`{ emote }` on whoever answers). */
    replies: Readonly<Record<string, KeeperBeat[]>>;
    /**
     * Not asked at all when this holds (Kyogre and Groudon share
     * `shore-side`: only the first of the two asks it, doc 68 §2.5).
     */
    skipWhen?: KeeperCondition;
    /**
     * Asked on this client alone, never as a party vote (doc 71 §16.1: the
     * farewell's Vow 3 is each player's own, to their own Partner). Solo it
     * is the same question either way.
     */
    local?: true;
}

export interface KeeperSceneSpec {
    mood: KeeperMood;
    /**
     * The Keeper's nameplate when it has a name of its own (Chime, doc 70
     * A3-3d, is a Chimecho); the species otherwise.
     */
    keeperName?: string;
    /** Before the fight. */
    intro: KeeperBlock;
    /** Asked after `intro`, answered before `challenge`. */
    choice?: KeeperChoice;
    /**
     * Asked after `outro`, before the money: a choice the fight earns (Ho-Oh's
     * cracked bell, `faraway-ember`; Team Rascal's report, `rascal-report`).
     * A scene has at most one of `choice` and `outroChoice` in spirit (doc 13
     * §8), but the engine does not forbid both.
     */
    outroChoice?: KeeperChoice;
    /** Everyone besides the Keeper who speaks or stands on its stage. */
    cast?: readonly KeeperCastMember[];
    /**
     * The arena's look (doc 68 §2.4 Latios): `graypatch` washes the arena
     * grey from the Keeper's arrival through the fight, and the outro heals
     * it, the Lugia treatment (`setGraypatch` / `healGraypatch`).
     */
    wash?: 'graypatch';
    /** The last word before the stripes, over the fight music. */
    challenge: KeeperBlock;
    /** After the win, with the Keeper still standing there. */
    outro: KeeperBlock;
    /** Money left behind, and the narrator line that says so. */
    reward?: { money: number; key: string };
    /** Said once the Keeper has gone (the dry-witness button). */
    after?: KeeperBlock;
    /** A one-shot sound for the entrance; any `sound/battle` key. */
    entranceSfx?: string;
    /**
     * No fight (doc 68 A2-4c, Jirachi going to sleep): `challenge` is not
     * said, and the outro, its choice, the reward and `after` all play in
     * the intro, which ends by passing the floor without a fight
     * (`ctx.passWithoutFight`), the way Mew's quiz does.
     */
    pass?: true;
}

/** What the scene may read from the save. Every reader is optional. */
export interface KeeperMemory {
    getChoice?(choiceId: string): Promise<string | null>;
    setChoice?(choiceId: string, option: string): Promise<void>;
    hasBeat?(beat: string): Promise<boolean>;
    getStoryFlag?(flag: string): Promise<boolean>;
}

/** Resolve every condition the spec mentions, once, up front. */
export async function readKeeperConditions(
    spec: KeeperSceneSpec,
    memory: KeeperMemory,
    isCleared: (dungeonId: string) => boolean,
): Promise<(condition: KeeperCondition) => boolean> {
    const known = new Map<string, boolean>();
    const keyOf = (c: KeeperCondition): string => JSON.stringify(c);
    const all = [
        ...[spec.intro, spec.challenge, spec.outro, spec.after ?? []]
            .flat()
            .filter(isKeeperVariant)
            .map(variant => variant.when),
        ...[spec.choice?.skipWhen, spec.outroChoice?.skipWhen].filter(
            (condition): condition is KeeperCondition => condition !== undefined,
        ),
    ];
    const evaluate = async (condition: KeeperCondition): Promise<boolean> => {
        const key = keyOf(condition);
        const cached = known.get(key);
        if (cached !== undefined) return cached;
        let value = false;
        if ('all' in condition) {
            value = true;
            for (const part of condition.all) value = (await evaluate(part)) && value;
        } else if ('choice' in condition) {
            value = (await memory.getChoice?.(condition.choice)) === condition.is;
        } else if ('flag' in condition) {
            value = (await memory.getStoryFlag?.(condition.flag)) === true;
        } else if ('beat' in condition) {
            value = (await memory.hasBeat?.(condition.beat)) === true;
        } else {
            value = isCleared(condition.cleared);
        }
        known.set(key, value);
        return value;
    };
    for (const condition of all) await evaluate(condition);
    return condition => known.get(keyOf(condition)) ?? false;
}

/** Flatten a block into the lines (and directions) this save hears, in order. */
export function resolveKeeperBlock(
    block: KeeperBlock,
    holds: (condition: KeeperCondition) => boolean,
): KeeperBeat[] {
    return block.flatMap(entry => {
        if (!isKeeperVariant(entry)) return [entry];
        return holds(entry.when) ? entry.lines : (entry.otherwise ?? []);
    });
}

/** A block's beats with BOTH sides of every variant, in order: everything it can say or stage. */
function everyBeat(block: KeeperBlock): KeeperBeat[] {
    return block.flatMap(entry => (isKeeperVariant(entry) ? [...entry.lines, ...(entry.otherwise ?? [])] : [entry]));
}

/**
 * Every beat a spec can play, whatever the save remembers: each block with
 * both sides of its variants, then each choice's replies. For a reader of
 * the whole scene (`keeperSceneAnimations` declares its one-shots from it).
 */
export function keeperSceneBeats(spec: KeeperSceneSpec): KeeperBeat[] {
    return [
        ...[spec.intro, spec.challenge, spec.outro, spec.after ?? []].flatMap(everyBeat),
        ...[spec.choice, spec.outroChoice].flatMap(choice => Object.values(choice?.replies ?? {}).flat()),
    ];
}

/** Every i18n key a spec can speak (for the key validator and specs). */
export function keeperSceneKeys(spec: KeeperSceneSpec): string[] {
    const keys: string[] = [];
    const beats = (list: readonly KeeperBeat[]) => {
        for (const entry of list) {
            if (!isKeeperDirection(entry)) keys.push(entry.key);
            else if ('prompt' in entry) keys.push(entry.prompt, `${entry.prompt}-opt.${KEEPER_PROMPT_OPTION}`);
        }
    };
    beats(everyBeat(spec.intro));
    beats(everyBeat(spec.challenge));
    beats(everyBeat(spec.outro));
    beats(everyBeat(spec.after ?? []));
    for (const choice of [spec.choice, spec.outroChoice]) {
        if (!choice) continue;
        keys.push(choice.promptKey);
        for (const option of choice.options) {
            keys.push(`${choice.promptKey}-opt.${option}`);
            beats(choice.replies[option] ?? []);
        }
    }
    if (spec.reward) keys.push(spec.reward.key);
    return keys;
}

/** The cast member a `cast:<id>` speaker names, if the spec has it. */
export function keeperCastMember(spec: KeeperSceneSpec, who: KeeperSpeaker): KeeperCastMember | undefined {
    if (!who.startsWith('cast:')) return undefined;
    const id = who.slice('cast:'.length);
    return spec.cast?.find(member => member.id === id);
}

function lineFor(ctx: BossEncounterContext, spec: KeeperSceneSpec, line: KeeperLine): StoryLine {
    const { script } = ctx;
    const emotion = line.emotion ?? 'Normal';
    switch (line.who) {
        case 'hero':
            return script.hero(line.key, emotion);
        case 'partner':
            return script.partner(line.key, emotion);
        case 'narrator':
            return script.narrator(line.key);
        case 'keeper':
            return script.as(keeperSpeaker(ctx, spec))(line.key, emotion);
        default: {
            const member = keeperCastMember(spec, line.who);
            const speaker = member
                ? { species: member.species, dexNo: member.dexNo, name: member.name ?? member.species }
                : keeperSpeaker(ctx, spec);
            return script.as(speaker)(line.key, emotion);
        }
    }
}

function keeperSpeaker(ctx: BossEncounterContext, spec: KeeperSceneSpec): StorySpeakerInfo {
    return { ...ctx.boss, name: spec.keeperName ?? ctx.boss.species };
}

/** The scene's cast on stage, by id: who is standing there right now. Exported for its spec (`cutscene-assets.spec.ts`). */
export class KeeperStage {
    private readonly actors = new Map<string, CutsceneActor>();
    /** Which way each actor was last turned: a cutscene actor's driver keeps none it can be asked for. Every actor is spawned facing down. */
    private readonly facings = new Map<string, Direction8>();

    constructor(
        private readonly ctx: BossEncounterContext,
        private readonly spec: KeeperSceneSpec,
    ) {}

    /** Hand the Keeper's own actor to the stage, so `{ leave: 'keeper' }` can take it off. */
    adopt(id: string, actor: CutsceneActor | null): void {
        if (actor) this.actors.set(id, actor);
    }

    /**
     * Stage every `present` member at once (the gang arrives together): the
     * spawns run side by side, so a slow link waits for the slowest sprite,
     * not for each in turn (up to `cutsceneBeatDeadlineMs` apiece, before).
     */
    async stagePresent(): Promise<void> {
        await Promise.all((this.spec.cast ?? [])
            .filter(member => member.present)
            .map(member => this.enter(member.id, false)));
    }

    /** A cast member arrives: a dash in from the side, unless `quiet`. */
    async enter(id: string, dash = true): Promise<void> {
        if (this.actors.has(id)) return;
        const member = this.spec.cast?.find(candidate => candidate.id === id);
        if (!member) return;
        const tile = { x: this.ctx.bossTile.x + member.offset.x, y: this.ctx.bossTile.y + member.offset.y };
        const actor = await bounded(this.ctx.spawn(member.species, tile).catch(() => null));
        if (!actor) return;
        if (this.ctx.isActive?.() === false) {
            actor.destroy();
            return;
        }
        this.actors.set(id, actor);
        if (!dash) return;
        // In from the side it stands on, fast, the swift mood's entrance.
        const fromX = actor.sprite.x + Math.sign(member.offset.x || 1) * 48;
        const toX = actor.sprite.x;
        for (const part of [actor.sprite, actor.shadow]) part.x = fromX;
        actor.sprite.setAlpha(0);
        await bounded(
            new Promise<void>(resolve => {
                this.ctx.scene.tweens.add({
                    targets: [actor.sprite, actor.shadow],
                    x: toX,
                    duration: 260,
                    ease: 'Quad.easeOut',
                    onComplete: () => resolve(),
                });
                this.ctx.scene.tweens.add({ targets: actor.sprite, alpha: 1, duration: 200 });
            }),
        );
        this.ctx.scene.cameras.main.shake(140, 0.004);
        await bounded(this.ctx.director.exclaim(this.ctx.player.sprite));
    }

    /** Where a cast member's feet are in the room right now, or null when it is not on stage. */
    positionOf(id: string): { x: number; y: number } | null {
        const actor = this.actors.get(id);
        return actor?.sprite.active ? { x: actor.sprite.x, y: actor.sprite.y } : null;
    }

    /**
     * A staged actor (the Keeper, a cast member) as a body a direction can
     * move, or null when it is not on stage.
     */
    actorBody(id: string): CutsceneBody | null {
        const actor = this.actors.get(id);
        if (!actor?.sprite.active) return null;
        return cutsceneActorBody(this.ctx, actor, {
            get: () => this.facings.get(id) ?? 'down',
            set: direction => this.facings.set(id, direction),
        });
    }

    /** A cast member goes: a quick fade. */
    async leave(id: string): Promise<void> {
        const actor = this.actors.get(id);
        if (!actor) return;
        this.actors.delete(id);
        this.facings.delete(id);
        await bounded(
            new Promise<void>(resolve => {
                this.ctx.scene.tweens.add({
                    targets: [actor.sprite, actor.shadow],
                    alpha: 0,
                    duration: 300,
                    onComplete: () => resolve(),
                });
            }),
        );
        actor.destroy();
    }

    destroy(): void {
        for (const actor of this.actors.values()) actor.destroy();
        this.actors.clear();
        this.facings.clear();
    }
}

/** A staged actor as a `CutsceneBody`: tweened straight to its tile, its facing kept by the stage. */
function cutsceneActorBody(
    ctx: BossEncounterContext,
    actor: CutsceneActor,
    facing: { get(): Direction8; set(direction: Direction8): void },
): CutsceneBody {
    const alive = () => actor.sprite.active;
    return {
        target: () => (alive() ? actor.sprite : null),
        facing: () => facing.get(),
        face: direction => {
            facing.set(direction);
            actor.driver?.setIdle(direction);
        },
        walkTo: async (tile, { speedPxPerSec, snap }) => {
            const x = tileToWorld(tile.x);
            const y = tileToWorld(tile.y);
            const dx = x - actor.sprite.x;
            const dy = y - actor.sprite.y;
            const distance = Math.hypot(dx, dy);
            if (distance < 1) return;
            const direction = stageDirection(dx, dy);
            facing.set(direction);
            const parts = [actor.sprite, actor.shadow];
            if (snap) {
                ctx.scene.tweens.killTweensOf(parts);
                for (const part of parts) part.setPosition(x, y);
                actor.driver?.setIdle(direction);
                return;
            }
            actor.driver?.playWalk(direction);
            await new Promise<void>(resolve => {
                ctx.scene.tweens.add({
                    targets: parts,
                    x,
                    y,
                    duration: Math.max(1, (distance / speedPxPerSec) * 1000),
                    ease: 'Linear',
                    onComplete: () => resolve(),
                });
            });
            if (alive()) actor.driver?.setIdle(direction);
        },
        playOnce: async (name, fallback, maxMs) => {
            if (!actor.driver) return;
            await playOneShot(actor.driver, { name, fallback, direction: facing.get(), maxMs }, ms => ctx.director.wait(ms), alive);
        },
        preloadAnimations: names => actor.driver?.preloadAnimations?.(names) ?? Promise.resolve(),
    };
}

/** The hero (this client's leader) as a `CutsceneBody`: a real walk on the grid, resynced by the boss floor after the scene. */
function heroBody(ctx: BossEncounterContext): CutsceneBody {
    const { player } = ctx;
    return {
        target: () => (player.sprite?.active ? player.sprite : null),
        facing: () => player.direction,
        face: direction => player.face(direction),
        walkTo: async (tile, { speedPxPerSec, snap }) => {
            const from = player.currentGridPosition;
            if (from.x === tile.x && from.y === tile.y) return;
            if (snap) player.cinematicStandAt(tile.x, tile.y, stageDirection(tile.x - from.x, tile.y - from.y));
            else await player.cinematicWalkTo(tile.x, tile.y, speedPxPerSec);
        },
        playOnce: (name, fallback, maxMs) => player.cinematicPlayOnce(name, fallback, maxMs),
        preloadAnimations: names => player.preloadAnimations(names),
    };
}

/** The body a staging direction names, or null when it is not on stage. */
function keeperBody(ctx: BossEncounterContext, stage: KeeperStage | null, id: KeeperActorId): CutsceneBody | null {
    if (id === 'hero') return heroBody(ctx);
    if (id === 'partner') return ctx.partnerBody?.() ?? null;
    return stage?.actorBody(id) ?? null;
}

/** Where a `{ face }` turns `body`: the direction, or toward the named lead (null when either is off stage, or they stand on one spot). */
function faceDirection(
    ctx: BossEncounterContext,
    stage: KeeperStage | null,
    body: CutsceneBody,
    to: KeeperFaceTarget,
): Direction8 | null {
    if (to !== 'hero' && to !== 'partner' && to !== 'keeper') return to;
    const from = body.target();
    const at = keeperBody(ctx, stage, to)?.target();
    if (!from || !at) return null;
    const dx = at.x - from.x;
    const dy = at.y - from.y;
    return Math.hypot(dx, dy) < 1 ? null : stageDirection(dx, dy);
}

/** What a block's staging directions leave for its end to undo. */
interface StagingState {
    /** A `{ pan }` moved the camera off the scene's framing. */
    panned: boolean;
}

/** Is Reduce motion on (the in-game setting, which defaults to the OS)? */
function motionReduced(ctx: BossEncounterContext): boolean {
    return ctx.reducedMotion?.() ?? prefersReducedMotion();
}

/**
 * Play one staging direction (`KeeperStagingDirection`). Local and bounded,
 * every one: a body that is not on stage is skipped, and a beat that cannot
 * finish (a starved game loop) is given up on at `cutsceneBeatDeadlineMs`.
 */
async function playStagingDirection(
    ctx: BossEncounterContext,
    stage: KeeperStage | null,
    entry: KeeperStagingDirection,
    state: StagingState,
): Promise<void> {
    const tuning = BALANCE.keeperDirections;
    if ('shake' in entry) {
        if (motionReduced(ctx)) return;
        const [ms, intensity] = tuning.shake[entry.shake];
        ctx.scene.cameras.main.shake(ms, intensity);
        await bounded(ctx.director.wait(ms));
        return;
    }
    if ('flash' in entry) {
        await bounded(ctx.director.flashWhite(Math.min(entry.flash, 2), tuning.flash.ms, tuning.flash.gapMs));
        return;
    }
    if ('walk' in entry) {
        const tile: GridPosition = { x: ctx.bossTile.x + entry.to.x, y: ctx.bossTile.y + entry.to.y };
        const body = keeperBody(ctx, stage, entry.walk);
        if (body) await bounded(body.walkTo(tile, { speedPxPerSec: tuning.walkPxPerSec, snap: motionReduced(ctx) }));
        return;
    }
    if ('face' in entry) {
        const body = keeperBody(ctx, stage, entry.face);
        const direction = body && faceDirection(ctx, stage, body, entry.to);
        if (body && direction) body.face(direction);
        return;
    }
    if ('emote' in entry) {
        const at = keeperBody(ctx, stage, entry.emote)?.target();
        if (at) await bounded(ctx.director.emote(at, entry.glyph, tuning.emoteHoldMs));
        return;
    }
    if ('pan' in entry) {
        const at = keeperBody(ctx, stage, entry.pan)?.target();
        if (!at) return;
        state.panned = true;
        if (motionReduced(ctx)) {
            const camera = ctx.scene.cameras.main;
            camera.stopFollow();
            camera.centerOn(at.x, at.y);
        } else {
            await bounded(ctx.director.panTo({ x: at.x, y: at.y }, tuning.panMs));
        }
        return;
    }
    const body = keeperBody(ctx, stage, entry.anim);
    if (body) await bounded(body.playOnce(entry.name, entry.fallback, tuning.animMaxMs));
}

/**
 * Say a resolved block: consecutive lines share one dialog batch (so the box
 * and the portrait never blink between two sentences), and a direction
 * closes the batch, stages, and opens the next.
 */
async function sayBeats(
    ctx: BossEncounterContext,
    spec: KeeperSceneSpec,
    beats: readonly KeeperBeat[],
    stage: KeeperStage | null,
): Promise<void> {
    let batch: KeeperLine[] = [];
    let dark = false;
    let white = false;
    // A painted black (`{ black: true, backdrop }`), and what the block laid on it or in the room.
    let held: HeldBlack | null = null;
    const props: Phaser.GameObjects.Image[] = [];
    const cameos: CutsceneActor[] = [];
    const staging: StagingState = { panned: false };
    const flush = async () => {
        if (batch.length === 0) return;
        const lines = batch;
        batch = [];
        await ctx.say(lines.map(line => lineFor(ctx, spec, line)));
    };
    try {
        for (const entry of beats) {
            if (ctx.isActive?.() === false) return;
            if (!isKeeperDirection(entry)) {
                batch.push(entry);
                continue;
            }
            await flush();
            if (isKeeperStagingDirection(entry)) await playStagingDirection(ctx, stage, entry, staging);
            else if ('enter' in entry) await stage?.enter(entry.enter);
            else if ('leave' in entry) await stage?.leave(entry.leave);
            else if ('black' in entry) {
                if (entry.black && !dark && entry.backdrop) {
                    held = (await bounded(overBackdrop(ctx.scene, entry.backdrop, 700))) ?? null;
                    if (!held) await toBlack(ctx, true);
                } else if (!entry.black && held) {
                    await liftHeld(held);
                    held = null;
                } else if (entry.black !== dark) await toBlack(ctx, entry.black);
                dark = entry.black;
            } else if ('prop' in entry) {
                const image = await bounded(layProp(ctx, stage, held, entry));
                if (image) props.push(image);
            } else if ('cameo' in entry) {
                const actor = held ? await bounded(stageCameo(ctx, held, entry.cameo)) : null;
                if (actor) cameos.push(actor);
            } else if ('white' in entry) {
                if (entry.white !== white) await toWhite(ctx, entry.white);
                white = entry.white;
            } else if ('music' in entry) {
                if (entry.music) ctx.music.play(entry.music, { fadeInMs: 900, crossfadeMs: 900 });
                else void ctx.music.stop(900);
            } else if ('sfx' in entry) void ctx.sfx.play(entry.sfx);
            else if ('pause' in entry) await bounded(ctx.director.wait(entry.pause));
            else await askPrompt(ctx, spec, entry.prompt);
        }
        await flush();
    } finally {
        await bounded(fadeProps(ctx, props));
        if (held) {
            if (ctx.isActive?.() !== false) await liftHeld(held);
            else held.destroy();
        } else if (dark && ctx.isActive?.() !== false) await toBlack(ctx, false);
        for (const actor of cameos) actor.destroy();
        if (white && ctx.isActive?.() !== false) await toWhite(ctx, false);
        // A pan is the block's: the scene's own framing takes the camera back.
        if (staging.panned && ctx.isActive?.() !== false) ctx.reframe?.();
    }
}

/** Lift a painted black and take it down, on a deadline. */
async function liftHeld(held: HeldBlack): Promise<void> {
    await bounded(held.lift(900));
    held.destroy();
}

/** Props go at a block's end: a quick fade, then gone. */
async function fadeProps(ctx: BossEncounterContext, props: Phaser.GameObjects.Image[]): Promise<void> {
    const live = props.filter(image => image.active);
    await Promise.all(
        live.map(
            image =>
                new Promise<void>(resolve => {
                    ctx.scene.tweens.add({ targets: image, alpha: 0, duration: 300, onComplete: () => resolve() });
                }),
        ),
    );
    for (const image of props) image.destroy();
}

/** The depth a room prop draws at: over the floor and the actors, under the dialog's own staging. */
const KEEPER_PROP_DEPTH = 8000;
/** A step, in room px: a prop stands this far in front of the Keeper, or (it has gone) ahead of the hero. */
const KEEPER_PROP_STEP_PX = 20;

/**
 * Lay a `{ prop }`: on the painting when one shows (at `at`, or its middle),
 * else in the room: where the Keeper stands, or over the hero's head. Null
 * when the prop is not on the CDN or there is nowhere to put it.
 */
async function layProp(
    ctx: BossEncounterContext,
    stage: KeeperStage | null,
    held: HeldBlack | null,
    entry: KeeperPropDirection,
): Promise<Phaser.GameObjects.Image | null> {
    if (held?.hasBackdrop) {
        const at = typeof entry.at === 'object' ? entry.at : { x: 160, y: 90 };
        return placeStoryProp(ctx.scene, held, entry.prop, at, { angle: entry.angle });
    }
    if (typeof entry.at === 'object' || !(await loadStoryProp(ctx.scene, entry.prop))) return null;
    if (ctx.isActive?.() === false) return null;
    const hero = ctx.player.sprite;
    // Over the hero's head for a gift; else where the Keeper stands, or (it
    // has gone) on the ground a step ahead of the hero.
    const keeper = entry.at === 'hero' ? null : stage?.positionOf('keeper');
    const point =
        entry.at === 'hero'
            ? { x: hero.x, y: hero.y - (hero.displayHeight || 24) }
            : keeper
              ? { x: keeper.x, y: keeper.y + KEEPER_PROP_STEP_PX }
              : { x: hero.x, y: hero.y - KEEPER_PROP_STEP_PX };
    // Its bottom on the ground it stands on, sorted with the actors by that
    // ground (a table in front of the Keeper hides its feet, not its face);
    // over the hero's head, above everyone.
    const image = ctx.scene.add
        .image(point.x, point.y, storyPropTextureKey(entry.prop))
        .setOrigin(0.5, 1)
        .setAngle(entry.angle ?? 0)
        .setDepth(entry.at === 'hero' ? KEEPER_PROP_DEPTH : dungeonActorDepth(point.y))
        .setAlpha(0);
    await new Promise<void>(resolve => {
        ctx.scene.tweens.add({ targets: image, alpha: 1, duration: 300, onComplete: () => resolve() });
    });
    return image;
}

/** Pin a cameo's sprite over the painting and glide it, if asked. The caller destroys it. */
async function stageCameo(ctx: BossEncounterContext, held: HeldBlack, cameo: KeeperCameo): Promise<CutsceneActor | null> {
    if (!held.hasBackdrop) return null;
    const actor = await ctx.spawn(cameo.species, ctx.bossTile).catch(() => null);
    if (!actor) return null;
    if (ctx.isActive?.() === false || !(await placeStoryActor(held, actor, cameo.at, { scale: cameo.scale, inMs: 700 }))) {
        actor.destroy();
        return null;
    }
    if (cameo.to) {
        actor.driver?.playWalk(stageDirection(cameo.to.x - cameo.at.x, cameo.to.y - cameo.at.y));
        void held.moveTo(actor.sprite, cameo.to, cameo.ms ?? 4000);
    }
    return actor;
}

/** Fade the room to white, or back from it (the farewell's bright fade). */
async function toWhite(ctx: BossEncounterContext, white: boolean): Promise<void> {
    if (white) await bounded(ctx.director.fadeToWhite(1600));
    else await bounded(ctx.director.fadeFromWhite(900));
}

/** Cut the camera to black, or bring it back, and wait for it (a deadline, never an event). */
async function toBlack(ctx: BossEncounterContext, black: boolean): Promise<void> {
    const camera = ctx.scene.cameras.main;
    const ms = black ? 700 : 900;
    if (black) camera.fadeOut(ms, 0, 0, 0);
    else camera.fadeIn(ms, 0, 0, 0);
    await bounded(ctx.director.wait(ms));
}

/** A one-option prompt ("Show me."): asked through the party vote, recorded nowhere. */
async function askPrompt(ctx: BossEncounterContext, spec: KeeperSceneSpec, promptKey: string): Promise<void> {
    await ctx.partyChoice({
        step: `prompt:${promptKey}`,
        promptKey,
        optionKeys: [KEEPER_PROMPT_OPTION],
        tieBreak: KEEPER_PROMPT_OPTION,
        speaker: keeperSpeaker(ctx, spec),
    });
}

function choiceAsker(ctx: BossEncounterContext, spec: KeeperSceneSpec, who: KeeperSpeaker): StorySpeakerInfo {
    if (who === 'partner') return ctx.script.cast.partner;
    if (who === 'hero') return ctx.script.cast.hero;
    const member = keeperCastMember(spec, who);
    if (member) return { species: member.species, dexNo: member.dexNo, name: member.name ?? member.species };
    return keeperSpeaker(ctx, spec);
}

/** Ask a Keeper choice through the party vote; record it; say its reply. Null when the scene ended. */
async function askKeeperChoice(
    ctx: BossEncounterContext,
    spec: KeeperSceneSpec,
    choice: KeeperChoice,
    memory: KeeperMemory,
    stage: KeeperStage | null,
    holds: (condition: KeeperCondition) => boolean = () => false,
): Promise<string | null> {
    const active = () => ctx.isActive?.() !== false;
    // Skipped, not cancelled: the scene goes on.
    if (choice.skipWhen && holds(choice.skipWhen)) return '';
    const asker = choiceAsker(ctx, spec, choice.asker ?? 'keeper');
    const option = choice.local
        ? await askLocally(ctx, choice, asker)
        : await ctx.partyChoice({
              step: choice.id,
              promptKey: choice.promptKey,
              optionKeys: [...choice.options],
              tieBreak: 'seeded',
              speaker: asker,
          });
    if (!active()) return null;
    await memory.setChoice?.(choice.id, option);
    if (!active()) return null;
    await sayBeats(ctx, spec, choice.replies[option] ?? [], stage);
    return option;
}

/** A `local` choice: this client's own story box, never the party vote. The first option if the box closed unanswered. */
async function askLocally(ctx: BossEncounterContext, choice: KeeperChoice, asker: StorySpeakerInfo): Promise<string> {
    const result = await ctx.say([ctx.script.choice(choice.id, choice.promptKey, [...choice.options], asker)]);
    const picked = result[choice.id];
    return picked && choice.options.includes(picked) ? picked : choice.options[0];
}

/** A lone guardian sprite that a slow CDN can never hold the scene hostage for. */
async function stageKeeper(ctx: BossEncounterContext): Promise<CutsceneActor | null> {
    let expired = false;
    const owned: { actor: CutsceneActor | null } = { actor: null };
    const work = ctx.spawnLoneBoss(ctx.bossTile).then(actor => {
        owned.actor = actor;
        if (expired || ctx.isActive?.() === false) {
            actor?.destroy();
            owned.actor = null;
            return null;
        }
        return actor;
    }).catch(() => null);
    const actor = await bounded(work);
    if (actor === undefined) {
        expired = true;
        owned.actor?.destroy();
        owned.actor = null;
    }
    return actor ?? null;
}

/** The arrival, by mood. Resolves with the Keeper on screen and the screen clear. */
async function arrive(ctx: BossEncounterContext, spec: KeeperSceneSpec): Promise<CutsceneActor | null> {
    const { director, music, sfx, player } = ctx;
    const entrance = () => {
        if (spec.entranceSfx) void sfx.play(spec.entranceSfx);
    };
    switch (spec.mood) {
        case 'loud': {
            void music.stop(300);
            entrance();
            ctx.scene.cameras.main.shake(400, 0.01);
            await bounded(director.flashWhite(2, 120, 90));
            await bounded(director.fadeToWhite(250));
            const actor = await stageKeeper(ctx);
            await bounded(director.fadeFromWhite(300));
            await bounded(director.exclaim(player.sprite));
            void sfx.play('EVT_Roar');
            return actor;
        }
        case 'swift': {
            entrance();
            await bounded(director.fadeToWhite(200));
            const actor = await stageKeeper(ctx);
            await bounded(director.fadeFromWhite(200));
            ctx.scene.cameras.main.shake(180, 0.006);
            await bounded(director.exclaim(player.sprite));
            return actor;
        }
        case 'solemn': {
            void music.stop(900);
            await bounded(director.wait(900));
            entrance();
            await bounded(director.fadeToWhite(500));
            const actor = await stageKeeper(ctx);
            await bounded(director.wait(600));
            await bounded(director.fadeFromWhite(600));
            return actor;
        }
        case 'playful': {
            entrance();
            await bounded(director.fadeToWhite(250));
            const actor = await stageKeeper(ctx);
            await bounded(director.fadeFromWhite(250));
            if (actor) await bounded(director.emote(actor.sprite, '♪'));
            return actor;
        }
        case 'unseen': {
            // Invisible until it chooses not to be: a shimmer, then there.
            const actor = await stageKeeper(ctx);
            // A Keeper with no body (no sprite anywhere, or one a slow link
            // never delivered) still announces itself.
            entrance();
            if (actor) {
                actor.sprite.setAlpha(0);
                actor.shadow.setAlpha(0);
                await bounded(director.sparkle(actor.sprite, 6, 16, 500));
                await bounded(
                    new Promise<void>(resolve =>
                        ctx.scene.tweens.add({
                            targets: [actor.sprite, actor.shadow],
                            alpha: 1,
                            duration: 900,
                            onComplete: () => resolve(),
                        }),
                    ),
                );
            }
            return actor;
        }
        default: {
            // calm: no flash, the Keeper is just there when you look
            const actor = await stageKeeper(ctx);
            entrance();
            return actor;
        }
    }
}

/**
 * Before the fight. Resolves on a WHITE screen with the fight music up,
 * exactly like the template: the caller swaps in the real spawn and fades
 * back in.
 */
export async function playKeeperIntro(
    ctx: BossEncounterContext,
    spec: KeeperSceneSpec,
    memory: KeeperMemory = {},
): Promise<void> {
    const active = () => ctx.isActive?.() !== false;
    if (!active()) return;
    // Before the first spawn, so the Keeper's and the cast's loads carry
    // every one-shot the scene's `{ anim }` names.
    ctx.declareKeeperAnimations?.(spec);
    const { director, music, player } = ctx;
    const isCleared = (id: string) => ctx.progress?.isCleared(id) ?? false;
    if (ctx.progress) await ctx.progress.whenLoaded();
    const holds = await readKeeperConditions(spec, memory, isCleared);
    if (!active()) return;

    player.turnLocked = true;
    // The grey is there before anyone walks in (Latios holds it back).
    if (spec.wash === 'graypatch') ctx.setGraypatch(true);
    if (spec.mood !== 'solemn' && spec.mood !== 'unseen') {
        music.play(BOSS_CUTSCENE_BGM.depths, { fadeInMs: 400, crossfadeMs: 300 });
    }
    await bounded(Promise.all([
        ctx.walkAlliesTo(ctx.walkInTarget),
        player.cinematicWalkTo(ctx.walkInTarget.x, ctx.walkInTarget.y, 72),
    ]));
    if (!active()) return;
    await bounded(director.wait(250));

    const stage = new KeeperStage(ctx, spec);
    stage.adopt('keeper', await arrive(ctx, spec));
    try {
        if (!active()) return;
        await stage.stagePresent();
        if (!active()) return;
        player.face('up');
        ctx.setEncounterStep?.('keeper.intro');
        await sayBeats(ctx, spec, resolveKeeperBlock(spec.intro, holds), stage);
        if (!active()) return;

        if (spec.choice) {
            ctx.setEncounterStep?.('keeper.choice');
            if ((await askKeeperChoice(ctx, spec, spec.choice, memory, stage, holds)) === null) return;
        }

        if (spec.pass) {
            await playKeeperPass(ctx, spec, memory, stage, holds);
            return;
        }

        music.play(BOSS_CUTSCENE_BGM.fight, { fadeInMs: 200 });
        ctx.setEncounterStep?.('keeper.challenge');
        await sayBeats(ctx, spec, resolveKeeperBlock(spec.challenge, holds), stage);
        if (!active()) return;
        await bounded(director.stripeWipe(650));
        if (!active()) return;
        await bounded(director.fadeToWhite(450));
        director.clearStripes();
    } finally {
        stage.destroy();
    }
    // Caller: spawn the real Keeper, then fadeFromWhite()
}

/**
 * A `pass` scene's second half, inside the intro: the outro's lines, its
 * choice, the gift and the witness, then white and the floor passed.
 */
async function playKeeperPass(
    ctx: BossEncounterContext,
    spec: KeeperSceneSpec,
    memory: KeeperMemory,
    stage: KeeperStage,
    holds: (condition: KeeperCondition) => boolean,
): Promise<void> {
    const active = () => ctx.isActive?.() !== false;
    const { director, music, sfx } = ctx;
    music.play(BOSS_CUTSCENE_BGM.heartwarming, { fadeInMs: 400, crossfadeMs: 400 });
    ctx.setEncounterStep?.('keeper.outro');
    await sayBeats(ctx, spec, resolveKeeperBlock(spec.outro, holds), stage);
    if (!active()) return;
    if (spec.outroChoice) {
        ctx.setEncounterStep?.('keeper.outro-choice');
        if ((await askKeeperChoice(ctx, spec, spec.outroChoice, memory, stage, holds)) === null) return;
    }
    if (spec.reward) {
        void sfx.play('DUN_Money');
        ctx.awardMoney(spec.reward.money);
        await ctx.say([ctx.script.narrator(spec.reward.key)]);
        if (!active()) return;
    }
    await sayBeats(ctx, spec, resolveKeeperBlock(spec.after ?? [], holds), stage);
    if (!active()) return;
    void sfx.play('EVT_CH01_Transition');
    await bounded(director.fadeToWhite(500));
    if (!active()) return;
    await ctx.passWithoutFight();
    if (!active()) return;
    await bounded(music.stop(900));
}

/** After the win: the Keeper's last word, its gift, and the witness. */
export async function playKeeperOutro(
    ctx: BossEncounterContext,
    spec: KeeperSceneSpec,
    memory: KeeperMemory = {},
): Promise<StoryTextResult> {
    const active = () => ctx.isActive?.() !== false;
    if (!active()) return {};
    ctx.declareKeeperAnimations?.(spec);
    const { director, music, sfx, player } = ctx;
    const isCleared = (id: string) => ctx.progress?.isCleared(id) ?? false;
    const holds = await readKeeperConditions(spec, memory, isCleared);
    if (!active()) return {};

    player.turnLocked = true;
    await bounded(director.wait(600));
    await bounded(director.fadeToWhite(700));
    if (!active()) return {};
    music.play(BOSS_CUTSCENE_BGM.heartwarming, { fadeInMs: 400, crossfadeMs: 400 });
    const stage = new KeeperStage(ctx, spec);
    stage.adopt('keeper', await stageKeeper(ctx));
    try {
        if (!active()) return {};
        await stage.stagePresent();
        if (!active()) return {};
        player.face('up');
        await bounded(director.fadeFromWhite(700));
        if (!active()) return {};
        ctx.setEncounterStep?.('keeper.outro');
        // The heal beat: the grey lifts off the arena as the Keeper lets go.
        if (spec.wash === 'graypatch') await bounded(ctx.healGraypatch(2200));
        if (!active()) return {};
        await sayBeats(ctx, spec, resolveKeeperBlock(spec.outro, holds), stage);
        if (!active()) return {};
        if (spec.outroChoice) {
            ctx.setEncounterStep?.('keeper.outro-choice');
            if ((await askKeeperChoice(ctx, spec, spec.outroChoice, memory, stage, holds)) === null) return {};
        }
        if (spec.reward) {
            void sfx.play('DUN_Money');
            ctx.awardMoney(spec.reward.money);
            await ctx.say([ctx.script.narrator(spec.reward.key)]);
            if (!active()) return {};
        }
        void sfx.play('EVT_CH01_Transition');
        await bounded(director.fadeToWhite(500));
    } finally {
        stage.destroy();
    }
    if (!active()) return {};
    await bounded(director.wait(300));
    await bounded(director.fadeFromWhite(500));
    if (!active()) return {};
    await sayBeats(ctx, spec, resolveKeeperBlock(spec.after ?? [], holds), null);
    await bounded(music.stop(1200));
    return {};
}
