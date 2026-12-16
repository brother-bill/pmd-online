import { BALANCE } from '../../../shared/config/balance.config';
import { storyFloorTrack } from '../../../shared/config/music-registry';
import { floorEncounterDef, floorEncounterEnemyId } from '../../story/config/story-floor-encounters.config';
import type { FloorEncounterDef } from '../../story/config/story-floor-encounters.config';
import type { GridPosition } from '../lib/turn-system';
import {
    floorEncounterBeat,
    guestStoryOutcome,
    guestStoryWrite,
} from '../../story/lib/party-story';
import type { PartyStoryWord, StoryMissionTally } from '../../story/lib/party-story';
import { isKeeperDirection, isKeeperStagingDirection, resolveKeeperBlock } from './keeper-scene';
import type {
    KeeperBeat,
    KeeperBlock,
    KeeperCondition,
    KeeperDirection,
    KeeperLine,
    KeeperSceneSpec,
    KeeperStagingDirection,
} from './keeper-scene';
import { endStaging, floorStagingHost, newStagingState, playStagingDirection, returnFromStaging, stagingNames } from './floor-staging';
import type { CutsceneBody, FloorKeeper, FloorStage } from './floor-staging';
import { JIRACHI_PARTNER_WAVE_KEY } from './keeper-scenes.act3';

/**
 * What a floor encounter borrows from `DungeonScene`, as live reads. Small on
 * purpose: everything Phaser (the sprite, the dialog, the music) stays in the
 * scene, so `floor-encounter.spec.ts` drives this controller with plain fakes.
 */
export interface FloorEncounterHost {
    // ─── the run ───
    /** The registry dungeon of a run that can hold one, else null (pit, raid, dojo, tutorial, story run). */
    dungeonId(): string | null;
    floor(): number;
    runInstanceId(): string;
    partyStory(): PartyStoryWord | null;
    /** Is a party session live? */
    partyActive(): boolean;
    storyTally(floor: number): StoryMissionTally;
    settleFloorBeat(beatId: string): void;
    // ─── the story ───
    /** Play the beat on this save (the director's `playedBeat`: a no-op unless due). */
    playedBeat(beatId: string): Promise<void>;
    /** Is the beat due on this save's own story right now? */
    dueOnOwnSave(beatId: string): Promise<boolean>;
    /**
     * What this save remembers, for a scene whose lines read it (Darkrai at
     * the Chasm's mouth reads `darkrai-verdict`), and who stands with the
     * team (the Lost and Found counts Tyranitar, `{ guest }`), read as the
     * scene plays. Absent: every condition reads as unmet, and a variant
     * says its `otherwise`.
     */
    readConditions?(scene: KeeperSceneSpec): Promise<(condition: KeeperCondition) => boolean>;
    /** A key scene seen to its end that is not this save's to play (the director's `witnessed`). */
    witnessed?(beatId: string): Promise<void>;
    /**
     * Has this save witnessed the beat's key scene early, as a guest (the
     * story state's `hasWitnessed`)? Absent: never, so no skip is offered.
     */
    hasWitnessed?(beatId: string): Promise<boolean>;
    /**
     * Ask watch-or-skip before a key scene this save witnessed early (doc 68
     * §3.8), as a story box choice: true to skip. Absent: never offered.
     */
    askSkip?(def: FloorEncounterDef): Promise<boolean>;
    // ─── the floor ───
    /** Where it stands: a free tile in the stairs' room, the same on every client. */
    pickTile(): GridPosition | null;
    roomIndexAt(pos: GridPosition): number;
    leaderAt(): GridPosition | null;
    /** The player phase is open and nothing else holds the input. */
    canSpeak(): boolean;
    /**
     * The board the encounter was staged on (the scene's turn engine): a
     * same-floor rebuild swaps it, and until `arm` runs again on the new one
     * a missing body means nothing, never a win.
     */
    board(): unknown;
    /** The mini-boss's tile, or null once it is off the board. */
    enemyPosition(enemyId: string): GridPosition | null;
    /** Stand the mini-boss up (or adopt the carried body with that id). */
    spawnBound(def: FloorEncounterDef, enemyId: string, tile: GridPosition): Promise<boolean>;
    /**
     * A display-only actor (no turn-system entity): the sleeper, a `scene`
     * body, and a freed mini-boss's stand-in for its outro.
     */
    spawnSleeper(def: FloorEncounterDef, tile: GridPosition): Promise<FloorActor | null>;
    // ─── the scene ───
    /** Say these lines as story boxes, holding the input until the last closes. */
    say(def: FloorEncounterDef, lines: readonly KeeperLine[]): Promise<void>;
    /**
     * The floor's stage for the runner's staging directions
     * (`floor-staging.ts`), read when a block plays one. Absent or null:
     * every direction is skipped, and the lines play as they would.
     */
    floorStage?(): FloorStage | null;
    /**
     * Hold the input across a block that stages between its boxes (true),
     * and give it back (false), so nobody takes a turn mid-scene.
     */
    holdInput?(held: boolean): void;
    partnerWave(): Promise<void>;
    /**
     * Hold the floor's music (true) or bring it back (false). Held with a
     * `track`, the scene plays that track instead of silence (a floor scene
     * with a track of its own, `STORY_FLOOR_BGM`).
     */
    holdMusic(held: boolean, track?: string): void;
    wait(ms: number): Promise<void>;
    reportError(error: unknown): void;
}

/** A display-only actor a floor encounter stands up, and the body its directions move. */
export interface FloorActor {
    destroy(): void;
    /** The actor as a staged body; absent (a stand-in with no driver), the directions on it are skipped. */
    body?(): CutsceneBody | null;
}

interface LiveEncounter {
    def: FloorEncounterDef;
    beat: string;
    tile: GridPosition;
    phase: 'waiting' | 'met' | 'done';
    sleeper: FloorActor | null;
    board: unknown;
    /** A bound mini-boss's tile as `poll` last saw it: where its outro stand-in stands. */
    lastAt: GridPosition | null;
    /** The freed mini-boss's display stand-in, up only while its outro plays. */
    standIn: FloorActor | null;
    /**
     * The skip for a scene this save witnessed early (doc 68 §3.8): `offer`
     * until the player answers, then `watch` or `skip`; null when there is
     * nothing to offer (a party, a scene never witnessed).
     */
    skip: 'offer' | 'watch' | 'skip' | null;
}

/** A direction a floor plays: the runner's staging ones and `{ sfx }`. */
type FloorDirection = KeeperStagingDirection | { sfx: string };

function isFloorDirection(entry: KeeperDirection): entry is FloorDirection {
    return isKeeperStagingDirection(entry) || 'sfx' in entry;
}

/**
 * The beats of a scene block this save hears on a floor: variants resolved,
 * the lines, and the directions a floor encounter plays, in order. Those are
 * the runner's staging directions (`KeeperStagingDirection`: walk, face,
 * emote, pan, shake, flash, anim, played by `floor-staging.ts`) and
 * `{ sfx }`. Every other direction is dropped on a floor, because a live
 * floor has no Keeper stage to give them: `black` (and its backdrop),
 * `prop`, `cameo`, `music`, `white`, `prompt`, `pause`, and the cast's
 * `enter` and `leave`. So one block can be written for both runners, and
 * the floor plays what it can and says every word.
 */
export function floorEncounterBeats(
    block: KeeperBlock,
    holds: (condition: KeeperCondition) => boolean = () => false,
): (KeeperLine | FloorDirection)[] {
    return resolveKeeperBlock(block, holds).filter(
        (entry): entry is KeeperLine | FloorDirection => !isKeeperDirection(entry) || isFloorDirection(entry),
    );
}

/** Does any staging direction in these beats point at the Keeper (so its body has to be on stage)? */
function namesKeeper(beats: readonly KeeperBeat[]): boolean {
    return beats.some(entry => isKeeperDirection(entry) && isKeeperStagingDirection(entry) && stagingNames(entry, 'keeper'));
}

/**
 * Mid-run story encounters (doc 70 §8.1, A3-5c; `story-floor-encounters.config.ts`).
 *
 * `arm` runs on every floor build with the beat the director handed that
 * floor (`floor-enter`, a home delivery) and stages the encounter
 * `floorEncounterBeat` names: the mochi-bound one as a mini-boss beside the
 * stairs, the dreaming star as a sleeper. `poll` runs every frame: the scene
 * is said when the leader reaches it, and the beat plays when the mini-boss
 * falls (by anyone's hand) or the star has been waved at.
 *
 * **Resume.** Nothing is written until the beat plays, so a quicksave, a
 * rejoin or a run lost before the fight leaves it due, and the floor stages
 * it again. A same-floor rebuild adopts the carried body (`spawnBound`), and
 * one already settled this run is never staged twice (`settled`).
 *
 * **Staging.** A block's staging directions and `{ sfx }` play between its
 * boxes (`play`), each this client's own and bounded, nothing on the wire.
 * `keeper` is the encounter's body: the live mini-boss for its bound line,
 * the sleeper or scene actor, and for a freed mini-boss's outro a display
 * stand-in at its last tile (the body is off the board by then).
 */
export class FloorEncounter {
    private live: LiveEncounter | null = null;
    private busy = false;
    /** Bumped by `clear`: an async step from an older floor stops. */
    private generation = 0;
    private settled = { runId: '', beats: new Set<string>() };
    private waved: (() => void) | null = null;

    constructor(private readonly host: FloorEncounterHost) {}

    /** The encounter staged on this floor, if any (for the test API and specs). */
    current(): { beat: string; phase: LiveEncounter['phase'] } | null {
        return this.live ? { beat: this.live.beat, phase: this.live.phase } : null;
    }

    /** Stage this floor's encounter, if one is due here. */
    async arm(ownBeat: string | null): Promise<void> {
        this.clear();
        const generation = this.generation;
        const dungeonId = this.host.dungeonId();
        if (!dungeonId) return;
        const beat = floorEncounterBeat({
            word: this.host.partyStory(),
            party: this.host.partyActive(),
            ownBeat,
            dungeonId,
            floor: this.host.floor(),
            settled: this.settledBeats(),
        });
        const def = floorEncounterDef(beat);
        if (!beat || !def) return;
        const skip = await this.skipOffer(beat, ownBeat);
        if (generation !== this.generation) return;
        const tile = this.host.pickTile();
        if (!tile) return;
        let sleeper: FloorActor | null = null;
        if (def.kind === 'bound') {
            const placed = await this.host.spawnBound(def, floorEncounterEnemyId(beat), tile);
            if (!placed || generation !== this.generation) return;
        } else {
            sleeper = await this.host.spawnSleeper(def, tile);
            if (generation !== this.generation) {
                sleeper?.destroy();
                return;
            }
            if (!sleeper) return;
        }
        console.debug(`[FloorEncounter] ${beat} staged at (${tile.x},${tile.y})`);
        this.live = { def, beat, tile, phase: 'waiting', sleeper, board: this.host.board(), lastAt: null, standIn: null, skip };
    }

    /** Every frame: speak when the leader arrives, settle when it is over. */
    poll(): void {
        const live = this.live;
        if (!live || this.busy || live.phase === 'done') return;
        if (this.host.board() !== live.board) return;
        if (live.def.kind === 'bound') {
            const at = this.host.enemyPosition(floorEncounterEnemyId(live.beat));
            if (!at) {
                this.run(() => this.free(live));
                return;
            }
            live.lastAt = at;
            if (live.phase === 'waiting' && this.host.canSpeak() && this.near(at)) this.run(() => this.meet(live));
            return;
        }
        if (live.phase !== 'waiting' || !this.host.canSpeak() || !this.near(live.tile)) return;
        this.run(() => (live.def.kind === 'scene' ? this.speak(live) : this.dream(live)));
    }

    /** The player performed an emote (A3-5c counts any emote as the wave). */
    noteLocalEmote(): void {
        this.waved?.();
    }

    /** The floor ends (a new floor, the scene's shutdown). */
    clear(): void {
        this.generation++;
        const live = this.live;
        live?.sleeper?.destroy();
        live?.standIn?.destroy();
        if (live) live.standIn = null;
        this.live = null;
        this.busy = false;
        this.waved = null;
    }

    /**
     * Offer the skip (doc 68 §3.8) when the scene is this save's own beat,
     * witnessed early, and the run is solo: in a party it plays in full on
     * every screen. A save that cannot be read offers nothing.
     */
    private async skipOffer(beat: string, ownBeat: string | null): Promise<LiveEncounter['skip']> {
        if (beat !== ownBeat || this.host.partyActive() || this.host.partyStory()) return null;
        try {
            return (await this.host.hasWitnessed?.(beat)) === true ? 'offer' : null;
        } catch (error) {
            this.host.reportError(error);
            return null;
        }
    }

    /**
     * Ask the offered skip before the scene's first word, once: the answer
     * holds for the rest of the encounter (the outro too). A box that fails
     * watches.
     */
    private async askSkip(live: LiveEncounter): Promise<void> {
        if (live.skip !== 'offer' || !this.host.askSkip) return;
        let skipped = false;
        try {
            skipped = await this.host.askSkip(live.def);
        } catch (error) {
            this.host.reportError(error);
        }
        live.skip = skipped ? 'skip' : 'watch';
    }

    private settledBeats(): Set<string> {
        const runId = this.host.runInstanceId();
        if (this.settled.runId !== runId) this.settled = { runId, beats: new Set() };
        return this.settled.beats;
    }

    private near(at: GridPosition): boolean {
        const leader = this.host.leaderAt();
        if (!leader) return false;
        const room = this.host.roomIndexAt(at);
        if (room < 0xf0 && this.host.roomIndexAt(leader) === room) return true;
        return Math.max(Math.abs(leader.x - at.x), Math.abs(leader.y - at.y)) <= BALANCE.storyEncounterReachTiles;
    }

    private run(step: () => Promise<void>): void {
        this.busy = true;
        const generation = this.generation;
        step()
            .catch(error => this.host.reportError(error))
            .finally(() => {
                if (generation === this.generation) this.busy = false;
            });
    }

    /** The scene's block as this save hears it on a floor. */
    private async beats(def: FloorEncounterDef, block: KeeperBlock): Promise<(KeeperLine | FloorDirection)[]> {
        const holds = (await this.host.readConditions?.(def.scene)) ?? (() => false);
        return floorEncounterBeats(block, holds);
    }

    /** The sleeper or scene actor as the block's Keeper: display only, so it may walk. */
    private actorKeeper(live: LiveEncounter): FloorKeeper {
        return { body: () => live.sleeper?.body?.() ?? null, origin: live.tile, displayOnly: true };
    }

    /**
     * Play a resolved block, as the boss floor's `sayBeats` does: consecutive
     * lines share one `say` (the box never blinks between two sentences),
     * and a direction closes the batch, plays, and the next line opens a new
     * one. The input is held across a block that stages anything, and a pan
     * hands the camera back to the leader at the block's end. A block with
     * no direction is one `say`, as it always was.
     */
    private async play(live: LiveEncounter, beats: readonly (KeeperLine | FloorDirection)[], keeper: FloorKeeper): Promise<void> {
        // A witnessed scene the player skipped: its blocks are not said or staged.
        if (live.skip === 'skip') return;
        const generation = this.generation;
        const staged = beats.some(entry => isKeeperDirection(entry));
        if (!staged) {
            await this.host.say(live.def, beats as readonly KeeperLine[]);
            return;
        }
        const stage = this.host.floorStage?.() ?? null;
        const host = stage ? floorStagingHost(stage, keeper) : null;
        const staging = newStagingState();
        let batch: KeeperLine[] = [];
        const flush = async () => {
            if (batch.length === 0) return;
            const lines = batch;
            batch = [];
            await this.host.say(live.def, lines);
        };
        this.host.holdInput?.(true);
        try {
            for (const entry of beats) {
                if (generation !== this.generation) return;
                if (!isKeeperDirection(entry)) {
                    batch.push(entry);
                    continue;
                }
                await flush();
                if (generation !== this.generation) return;
                if ('sfx' in entry) stage?.sfx(entry.sfx);
                else if (host) await playStagingDirection(host, entry, staging);
            }
            await flush();
            if (host && generation === this.generation) await returnFromStaging(host, staging, () => generation === this.generation);
        } finally {
            if (host && generation === this.generation) endStaging(host, staging);
            this.host.holdInput?.(false);
        }
    }

    /** The bound line, said once as the team reaches it, over the live mini-boss. */
    private async meet(live: LiveEncounter): Promise<void> {
        const generation = this.generation;
        live.phase = 'met';
        await this.askSkip(live);
        if (generation !== this.generation) return;
        const id = floorEncounterEnemyId(live.beat);
        const origin = this.host.enemyPosition(id) ?? live.lastAt ?? live.tile;
        const stage = () => this.host.floorStage?.() ?? null;
        await this.play(live, await this.beats(live.def, live.def.scene.intro), {
            body: () => stage()?.enemy(id) ?? null,
            origin,
            displayOnly: false,
        });
    }

    /**
     * A `scene` encounter (the Chasm's mouth, the Lost and Found): said, and
     * over. One with a track of its own (`STORY_FLOOR_BGM`, ticket #5223)
     * plays it from the first line, and the floor's track comes back after.
     */
    private async speak(live: LiveEncounter): Promise<void> {
        const generation = this.generation;
        live.phase = 'met';
        await this.askSkip(live);
        if (generation !== this.generation) return;
        const track = storyFloorTrack(live.beat);
        if (track) this.host.holdMusic(true, track);
        try {
            await this.play(live, await this.beats(live.def, live.def.scene.intro), this.actorKeeper(live));
            if (generation !== this.generation) return;
            await this.settle(live);
            if (generation !== this.generation) return;
            const outro = await this.beats(live.def, live.def.scene.outro);
            if (generation !== this.generation) return;
            if (outro.length) await this.play(live, outro, this.actorKeeper(live));
        } finally {
            if (track && generation === this.generation) this.host.holdMusic(false);
        }
    }

    /**
     * The mini-boss fell: the hold breaks, the beat plays, they go home. Its
     * body went with the fall, so an outro that stages the Keeper stands a
     * display actor at its last tile for the lines, and takes it down after.
     */
    private async free(live: LiveEncounter): Promise<void> {
        const generation = this.generation;
        // Fell before anyone met it: the skip is still asked before its outro.
        await this.askSkip(live);
        if (generation !== this.generation) return;
        await this.settle(live);
        if (generation !== this.generation) return;
        const outro = await this.beats(live.def, live.def.scene.outro);
        if (generation !== this.generation) return;
        const origin = live.lastAt ?? live.tile;
        if (namesKeeper(outro)) {
            const standIn = await this.host.spawnSleeper(live.def, origin);
            if (generation !== this.generation) {
                standIn?.destroy();
                return;
            }
            live.standIn = standIn;
        }
        try {
            await this.play(live, outro, { body: () => live.standIn?.body?.() ?? null, origin, displayOnly: true });
        } finally {
            live.standIn?.destroy();
            live.standIn = null;
        }
    }

    /** A3-5c: the star talks in its sleep, waits for a wave, and smiles. */
    private async dream(live: LiveEncounter): Promise<void> {
        const generation = this.generation;
        live.phase = 'met';
        await this.askSkip(live);
        if (generation !== this.generation) return;
        this.host.holdMusic(true);
        try {
            await this.play(live, await this.beats(live.def, live.def.scene.intro), this.actorKeeper(live));
            if (generation !== this.generation) return;
            const waved = await this.waitForWave(generation);
            if (generation !== this.generation) return;
            if (!waved) {
                await this.host.partnerWave();
                if (generation !== this.generation) return;
                await this.host.say(live.def, [{ who: 'narrator', key: JIRACHI_PARTNER_WAVE_KEY }]);
                if (generation !== this.generation) return;
            }
            await this.settle(live);
            if (generation !== this.generation) return;
            await this.play(live, await this.beats(live.def, live.def.scene.outro), this.actorKeeper(live));
        } finally {
            if (generation === this.generation) this.host.holdMusic(false);
        }
    }

    /** Resolves true on the player's emote, false once the wait runs out. */
    private waitForWave(generation: number): Promise<boolean> {
        return new Promise(resolve => {
            this.waved = () => {
                this.waved = null;
                resolve(true);
            };
            void this.host.wait(BALANCE.storyStarWaveWaitMs).then(() => {
                if (generation === this.generation) this.waved = null;
                resolve(false);
            });
        });
    }

    /**
     * Over for this run, and credit where the party rules give it: solo and
     * the starter play the beat; a guest plays it only when it was due on
     * their own save too and they did their share of the run
     * (`guestStoryOutcome`). A key scene (the Chasm's mouth) a guest saw
     * but may not play is witnessed, so their act gate counts it.
     */
    private async settle(live: LiveEncounter): Promise<void> {
        live.phase = 'done';
        this.settledBeats().add(live.beat);
        this.host.settleFloorBeat(live.beat);
        const word = this.host.partyStory();
        if (!word || word.starter) {
            await this.host.playedBeat(live.beat);
            return;
        }
        const own = (await this.host.dueOnOwnSave(live.beat)) ? live.beat : null;
        const outcome = guestStoryOutcome(live.beat, own, this.host.storyTally(this.host.floor()));
        const write = guestStoryWrite(outcome);
        if (write === 'play') await this.host.playedBeat(live.beat);
        else if (write === 'witness') await this.host.witnessed?.(live.beat);
    }
}
