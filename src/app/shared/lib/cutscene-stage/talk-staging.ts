import type { Direction8 } from '../../types/grid';
import { stageDirection } from './stage-direction';
import type { StagePoint } from './stage-direction';

/**
 * Talk staging (owner R2, 2026-11-27: "I wish the pokemon talking to each
 * other would face each other (in all cutscenes too, would be more
 * immersive)").
 *
 * One line-aware hook, installed by the shared runners rather than written
 * into each script: `DistrictScene.runStoryScene` (every square, Landing,
 * Guild Grounds and region scene), the boss floor's scene (boss and Keeper
 * scenes) and the beach. Each frame it reads who the story box is showing
 * (`StorySaySession.currentSpeaker`, a signal read) and, when the speaker
 * changes, turns the speaking body toward the one it addresses and that one
 * back:
 *
 * - **the addressee** is the previous speaker, or the hero when there was
 *   none (or the previous speaker is not on stage, or is the speaker);
 * - **a body** is matched by the line's `who` (the cast id `castLines` and
 *   `StoryScript.hero` / `partner` stamp on it), then by species when one
 *   body on stage is that species, then by dex number the same way. An
 *   ambiguous or absent match turns nobody;
 * - **the script wins.** A body the script turned itself (a `faceToward`,
 *   a `face`, a Keeper scene's `{ face }`, a keeper's `setIdle`) since talk
 *   staging last saw it is left alone for the next turn it would have got,
 *   and taken back after that. A body mid-walk is never turned.
 *
 * How a script's turn is noticed: every frame, each body's `stamp` is
 * compared with the frame before. A body that counts its own scripted turns
 * (`scriptTurns`: a stage actor) is stamped by that count, so its walks do
 * not read as turns and a turn made in the same tick it spawned still does;
 * any other body by its facing.
 *
 * Nothing here touches Phaser, the DOM or the clock. The framing half (the
 * speaker kept clear of the box and its face) is the runner's: it gets each
 * line's pair through `onLine`.
 */

/** Something on stage a line can be said by: a stage actor, a keeper, the walker, a dungeon body. */
export interface TalkBody {
    /** Stable identity across frames (the sprite): bodies are re-listed every frame. */
    readonly ref: object;
    /** The species as the stage drew it ('' when unknown). */
    readonly species: string;
    readonly dexNo?: number;
    /** The cast id a line names it by: 'hero', 'partner', a scene cast id. */
    readonly who?: string;
    /** Its feet, world px; null while it is not on stage (hidden, faded out, gone). */
    at(): StagePoint | null;
    /** Its drawn frame, world px, while on stage (what a runner frames). */
    bounds?(): TalkRect | null;
    /** The way it faces now. */
    facing(): Direction8;
    /** Talk staging's own turn (never counted as the script's). */
    turn(direction: Direction8): void;
    /** A walk or a tween is moving it: never turned, and its facing changes are not the script's. */
    busy?(): boolean;
    /** How many times the script has turned it, for a body that counts (`StageActor`). */
    scriptTurns?(): number;
    /**
     * A body that outlives the scene: a station keeper, or a dungeon's hero
     * and Partner, whose facing the fight after the scene starts from. At
     * `end()` it is turned back to the facing the scene itself last gave it
     * (as first listed, or after the scene's own turn or walk), unless the
     * scene turned it after talk staging did.
     */
    readonly persistent?: boolean;
}

/** What a line says about who says it (the slice of `StorySpeaker` read here). */
export interface TalkSpeaker {
    who?: string;
    species?: string;
    dexNo?: number;
    name?: string;
}

export interface TalkStagingHost {
    /** Everyone who could be talking, this frame. */
    bodies(): readonly TalkBody[];
    /** The speaker of the line on screen; null between lines and for narration. */
    speaker(): TalkSpeaker | null;
    /**
     * Who the hero is, for a line with no one before it to answer (the cast
     * id 'hero' alone when absent; give the species for a stage whose hero
     * is an actor nobody named).
     */
    hero?(): TalkSpeaker | null;
    /** Each new speaker on stage, with who they address (null: nobody on stage). */
    onLine?(speaker: TalkBody, addressee: TalkBody | null): void;
}

interface Seen {
    stamp: number | string;
    /** The script turned it since talk staging last did. */
    held: boolean;
    /** Its facing when last watched (or as talk staging left it). */
    facing: Direction8;
    /**
     * The facing the scene itself last gave it: as first listed, or after
     * the scene's own turn or walk. What a persistent body goes back to.
     */
    rest: Direction8;
    /** The facing talk staging last left it in, until the scene turns it again. */
    turned?: Direction8;
}

/** Same species, whatever the case or punctuation a caller spelled it with. */
export function talkSpeciesKey(species: string | undefined): string {
    return (species ?? '').toLowerCase().replace(/[^a-z0-9]+/g, '');
}

/** Who says a line, as one comparable key; null for a line nobody on stage can say. */
export function talkSpeakerKey(speaker: TalkSpeaker | null | undefined): string | null {
    if (!speaker) return null;
    if (speaker.who) return `who:${speaker.who}`;
    const species = talkSpeciesKey(speaker.species);
    if (species) return `species:${species}`;
    if (speaker.dexNo !== undefined) return `dex:${speaker.dexNo}`;
    return speaker.name ? `name:${speaker.name}` : null;
}

/** The one body on stage that says a line by `speaker`, or null (none, or more than one). */
export function matchTalkBody(speaker: TalkSpeaker, bodies: readonly TalkBody[]): TalkBody | null {
    const live = bodies.filter(body => body.at() !== null);
    const one = (found: readonly TalkBody[]) => (found.length === 1 ? found[0] : null);
    if (speaker.who) {
        const named = live.filter(body => body.who === speaker.who);
        if (named.length > 0) return one(named);
    }
    const species = talkSpeciesKey(speaker.species);
    if (species) {
        const found = live.filter(body => talkSpeciesKey(body.species) === species);
        // A body that answers to another id is not this speaker (two Bidoof, one of them named).
        const unclaimed = speaker.who ? found.filter(body => !body.who || body.who === speaker.who) : found;
        if (unclaimed.length > 0) return one(unclaimed);
    }
    if (speaker.dexNo !== undefined) return one(live.filter(body => body.dexNo === speaker.dexNo));
    return null;
}

/** The way `from` faces to look at `to`; null when they stand on one spot. */
export function directionToward(from: StagePoint, to: StagePoint): Direction8 | null {
    const dx = to.x - from.x;
    const dy = to.y - from.y;
    if (Math.abs(dx) < 0.5 && Math.abs(dy) < 0.5) return null;
    return stageDirection(dx, dy);
}

export class TalkStaging {
    private readonly seen = new Map<object, Seen>();
    private lastKey: string | null = null;
    /** The speaker before the current one (what the next line addresses). */
    private previous: TalkSpeaker | null = null;
    private current: TalkSpeaker | null = null;
    private ended = false;

    constructor(private readonly host: TalkStagingHost) {}

    /** One frame: note what the script turned, then stage a new line if there is one. */
    step(): void {
        if (this.ended) return;
        const bodies = this.host.bodies();
        this.watch(bodies);
        const speaker = this.host.speaker();
        const key = talkSpeakerKey(speaker);
        // Narration, and the gap between two boxes, keep the conversation:
        // the line after them still answers the last one said.
        if (!speaker || key === null || key === this.lastKey) return;
        this.lastKey = key;
        if (this.current) this.previous = this.current;
        this.current = speaker;
        this.stageLine(speaker, bodies);
    }

    /**
     * The scene is over: every persistent body talk staging turned, and the
     * script did not turn since, goes back to the way it faced before.
     */
    end(): void {
        if (this.ended) return;
        this.ended = true;
        for (const body of this.host.bodies()) {
            const seen = this.seen.get(body.ref);
            if (!body.persistent || !seen || seen.turned === undefined) continue;
            if (body.facing() !== seen.turned || seen.rest === seen.turned) continue;
            body.turn(seen.rest);
        }
        this.seen.clear();
    }

    private stamp(body: TalkBody): number | string {
        return body.scriptTurns ? body.scriptTurns() : body.facing();
    }

    private watch(bodies: readonly TalkBody[]): void {
        const listed = new Set<object>();
        for (const body of bodies) {
            listed.add(body.ref);
            const stamp = this.stamp(body);
            const facing = body.facing();
            const seen = this.seen.get(body.ref);
            if (!seen) {
                // A body that counts its turns starts from none; any other
                // starts from however it stands when first listed.
                this.seen.set(body.ref, { stamp, held: body.scriptTurns ? stamp !== 0 : false, facing, rest: facing });
                continue;
            }
            if (facing !== seen.facing) {
                // The scene turned or walked it: that facing is the scene's
                // own, and the one a persistent body goes back to.
                seen.facing = facing;
                seen.rest = facing;
                seen.turned = undefined;
            }
            if (stamp === seen.stamp) continue;
            seen.stamp = stamp;
            // A walk turns a body that has no count; that is not the script facing it.
            if (body.busy?.() && !body.scriptTurns) continue;
            seen.held = true;
            seen.turned = undefined;
        }
        for (const ref of [...this.seen.keys()]) if (!listed.has(ref)) this.seen.delete(ref);
    }

    private stageLine(speaker: TalkSpeaker, bodies: readonly TalkBody[]): void {
        const body = matchTalkBody(speaker, bodies);
        if (!body) return;
        const addressee = this.addresseeFor(body, bodies);
        if (addressee) {
            this.turn(body, addressee);
            this.turn(addressee, body);
        }
        this.host.onLine?.(body, addressee);
    }

    private addresseeFor(speaker: TalkBody, bodies: readonly TalkBody[]): TalkBody | null {
        const previous = this.previous ? matchTalkBody(this.previous, bodies) : null;
        if (previous && previous !== speaker) return previous;
        const hero = matchTalkBody(this.host.hero?.() ?? { who: 'hero' }, bodies);
        return hero && hero !== speaker ? hero : null;
    }

    private turn(body: TalkBody, toward: TalkBody): void {
        const seen = this.seen.get(body.ref);
        if (!seen) return;
        if (seen.held) {
            // The script's facing holds for this line; the next one is ours again.
            seen.held = false;
            return;
        }
        if (body.busy?.()) return;
        const from = body.at();
        const to = toward.at();
        if (!from || !to) return;
        const direction = directionToward(from, to);
        if (!direction) return;
        body.turn(direction);
        seen.turned = seen.facing = body.facing();
        seen.stamp = this.stamp(body);
    }
}

// ─── bodies ───

/** The slice of a Phaser sprite a talk body reads. */
export interface TalkSprite {
    readonly x: number;
    readonly y: number;
    readonly visible: boolean;
    readonly alpha: number;
    readonly active: boolean;
    readonly displayWidth: number;
    readonly displayHeight: number;
    readonly originX: number;
    readonly originY: number;
}

/** A body's drawn frame, world px: what a runner keeps clear of the story box. */
export interface TalkRect {
    x: number;
    y: number;
    width: number;
    height: number;
}

function drawnBounds(sprite: TalkSprite): TalkRect | null {
    if (!standing(sprite)) return null;
    return {
        x: sprite.x - sprite.displayWidth * sprite.originX,
        y: sprite.y - sprite.displayHeight * sprite.originY,
        width: sprite.displayWidth,
        height: sprite.displayHeight,
    };
}

/** Below this a body is fading out of the scene, not standing in it. */
const ON_STAGE_ALPHA = 0.05;

function standing(sprite: TalkSprite): StagePoint | null {
    return sprite.active && sprite.visible && sprite.alpha > ON_STAGE_ALPHA ? { x: sprite.x, y: sprite.y } : null;
}

/** Anything drawn by a sprite and turned by a driver: a station keeper, the walker, a dungeon cameo. */
export function spriteTalkBody(body: {
    sprite: TalkSprite;
    species: string;
    dexNo?: number;
    who?: string;
    /** Its facing now; a driver that cannot say reads as the last way talk staging turned it. */
    facing(): Direction8 | undefined;
    turn(direction: Direction8): void;
    busy?(): boolean;
    persistent?: boolean;
}): TalkBody {
    let turned: Direction8 = 'down';
    return {
        ref: body.sprite,
        species: body.species,
        ...(body.dexNo !== undefined ? { dexNo: body.dexNo } : {}),
        ...(body.who ? { who: body.who } : {}),
        ...(body.persistent ? { persistent: true } : {}),
        at: () => standing(body.sprite),
        bounds: () => drawnBounds(body.sprite),
        facing: () => body.facing() ?? turned,
        turn: direction => {
            turned = direction;
            body.turn(direction);
        },
        ...(body.busy ? { busy: body.busy } : {}),
    };
}

/** The slice of `StageActor` a talk body reads. */
export interface TalkStageActor {
    readonly sprite: TalkSprite;
    readonly cast: { readonly species: string };
    readonly direction: Direction8;
    readonly moving: boolean;
    readonly scriptTurns: number;
    readonly driver: { readonly posed: boolean };
    turnForTalk(direction: Direction8): void;
}

/**
 * A stage actor (`CutsceneStage.spawn`) as a talk body. `who` names it for
 * a stage that knows which actor plays which cast id; without it, the
 * line's species finds it.
 */
export function stageActorTalkBody(actor: TalkStageActor, who?: string): TalkBody {
    return {
        ref: actor.sprite,
        species: actor.cast.species,
        ...(who ? { who } : {}),
        at: () => standing(actor.sprite),
        bounds: () => drawnBounds(actor.sprite),
        facing: () => actor.direction,
        turn: direction => actor.turnForTalk(direction),
        busy: () => actor.moving || actor.driver.posed,
        scriptTurns: () => actor.scriptTurns,
    };
}
