import { BALANCE } from '../../../shared/config/balance.config';
import { floorEncounterDef, floorEncounterEnemyId } from '../../story/config/story-floor-encounters.config';
import type { FloorEncounterDef } from '../../story/config/story-floor-encounters.config';
import type { GridPosition } from '../lib/turn-system';
import {
    floorEncounterBeat,
    guestStoryOutcome,
    guestStoryWrite,
} from '../../story/lib/party-story';
import type { PartyStoryWord, StoryMissionTally } from '../../story/lib/party-story';
import { isKeeperDirection, resolveKeeperBlock } from './keeper-scene';
import type { KeeperBlock, KeeperCondition, KeeperLine, KeeperSceneSpec } from './keeper-scene';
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
     * the Chasm's mouth reads `darkrai-verdict`). Absent: every condition
     * reads as unmet, and a variant says its `otherwise`.
     */
    readConditions?(scene: KeeperSceneSpec): Promise<(condition: KeeperCondition) => boolean>;
    /** A key scene seen to its end that is not this save's to play (the director's `witnessed`). */
    witnessed?(beatId: string): Promise<void>;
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
    /** A display-only actor (no turn-system entity). */
    spawnSleeper(def: FloorEncounterDef, tile: GridPosition): Promise<{ destroy(): void } | null>;
    // ─── the scene ───
    /** Say these lines as story boxes, holding the input until the last closes. */
    say(def: FloorEncounterDef, lines: readonly KeeperLine[]): Promise<void>;
    partnerWave(): Promise<void>;
    /** Hold the floor's music (true) or bring it back (false). */
    holdMusic(held: boolean): void;
    wait(ms: number): Promise<void>;
    reportError(error: unknown): void;
}

interface LiveEncounter {
    def: FloorEncounterDef;
    beat: string;
    tile: GridPosition;
    phase: 'waiting' | 'met' | 'done';
    sleeper: { destroy(): void } | null;
    board: unknown;
}

/**
 * The lines of a scene block this save hears: variants resolved, directions
 * dropped. A floor encounter has no Keeper stage, so every direction goes,
 * the runner's staging ones (`KeeperStagingDirection`) included: the same
 * block can be written once for both and the floor says only its words.
 */
export function floorEncounterLines(block: KeeperBlock, holds: (condition: KeeperCondition) => boolean = () => false): KeeperLine[] {
    return resolveKeeperBlock(block, holds).filter((entry): entry is KeeperLine => !isKeeperDirection(entry));
}

/**
 * A free tile for a floor encounter: the walkable tile nearest the stairs
 * (never the stairs themselves), ties broken by x then y, so every client of
 * a party picks the same one from the same floor.
 */
export function floorEncounterTile(candidates: readonly GridPosition[], stairs: GridPosition | null): GridPosition | null {
    const near = stairs ?? candidates[0];
    if (!near) return null;
    const dist = (p: GridPosition) => Math.abs(p.x - near.x) + Math.abs(p.y - near.y);
    const pool = candidates.filter(p => !stairs || p.x !== stairs.x || p.y !== stairs.y);
    pool.sort((a, b) => dist(a) - dist(b) || a.x - b.x || a.y - b.y);
    return pool[0] ?? null;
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
        const tile = this.host.pickTile();
        if (!tile) return;
        let sleeper: { destroy(): void } | null = null;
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
        this.live = { def, beat, tile, phase: 'waiting', sleeper, board: this.host.board() };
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
        this.live?.sleeper?.destroy();
        this.live = null;
        this.busy = false;
        this.waved = null;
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

    /** The scene's block as this save hears it. */
    private async lines(def: FloorEncounterDef, block: KeeperBlock): Promise<KeeperLine[]> {
        const holds = (await this.host.readConditions?.(def.scene)) ?? (() => false);
        return floorEncounterLines(block, holds);
    }

    /** The bound line, said once as the team reaches it. */
    private async meet(live: LiveEncounter): Promise<void> {
        live.phase = 'met';
        await this.host.say(live.def, await this.lines(live.def, live.def.scene.intro));
    }

    /** A `scene` encounter (the Chasm's mouth, the Lost and Found): said, and over. */
    private async speak(live: LiveEncounter): Promise<void> {
        const generation = this.generation;
        live.phase = 'met';
        await this.host.say(live.def, await this.lines(live.def, live.def.scene.intro));
        if (generation !== this.generation) return;
        await this.settle(live);
        if (generation !== this.generation) return;
        const outro = await this.lines(live.def, live.def.scene.outro);
        if (outro.length) await this.host.say(live.def, outro);
    }

    /** The mini-boss fell: the hold breaks, the beat plays, they go home. */
    private async free(live: LiveEncounter): Promise<void> {
        const generation = this.generation;
        await this.settle(live);
        if (generation !== this.generation) return;
        await this.host.say(live.def, await this.lines(live.def, live.def.scene.outro));
    }

    /** A3-5c: the star talks in its sleep, waits for a wave, and smiles. */
    private async dream(live: LiveEncounter): Promise<void> {
        const generation = this.generation;
        live.phase = 'met';
        this.host.holdMusic(true);
        try {
            await this.host.say(live.def, await this.lines(live.def, live.def.scene.intro));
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
            await this.host.say(live.def, await this.lines(live.def, live.def.scene.outro));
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
