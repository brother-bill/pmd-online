import Phaser from 'phaser';
import { hashString } from '@singularity/pmd-contracts';
import { BALANCE } from '../../../shared/config/balance.config';
import { SLEEP_POSE_ANIMATIONS } from '../../../shared/config/sprite-animation-sets';
import { PMDAnimationDriver } from '../../../shared/lib/dungeon/dungeon-player/pmd-animation-driver';
import type { Direction8 } from '../../../shared/lib/dungeon/dungeon-player/pmd-animation-driver';
import type { PokemonSpriteManager } from '../../../shared/lib/dungeon/dungeon-player/pokemon-sprite-manager';
import { deltaToDir } from '../../../shared/lib/dungeon/grid-util';
import { getPMDSpriteInfo } from '../../../shared/lib/pokemon-data/pmd-species-adapter';
import { addWorldText } from '../../../shared/lib/canvas-text/canvas-text';
import { createSpeechBubble, type SpeechBubble } from '../../../shared/lib/canvas-text/speech-bubble';
import {
    CAMP_BUBBLE,
    campBubbleFits,
    campCast,
    campDrawnBox,
    campExtentOf,
    campLettersFit,
    campRandom,
    campReach,
    campSwimReach,
    campWanderTarget,
    type CampExtent,
    type CampGround,
    type CampPoint,
    type CampRect,
} from '../../../shared/lib/camps/camp-layout';
import { DISTRICT_DEPTHS, sortMonByFeet } from '../district/district-plumbing';
import { liveDisplayHeight, sleeperLetter } from '../hub-world/square-sleeper';
import type { PmdRosterEntry } from '../../services/database/database.service';
import { CAMP_CHATTER_LINES } from '../../../shared/config/camps.config';

/**
 * A Friend Area's residents (doc 65 §5): the Pokémon that live there,
 * standing on the camp's own ground (`camp-layout.ts`), each doing one of
 * three things a resting Pokémon does — idling, strolling a little way from
 * its spot and back, or asleep with a "zzZ" drifting over it — and now and
 * then saying something to whoever is near (`story.camp.chatter.*`).
 *
 * The same pieces as the square's: PMDCollab sprites through the loader,
 * feet-sorted depth (`sortMonByFeet`), the sleeper's floating letters
 * (`sleeperLetter`) and the world speech bubble. Nothing here writes the
 * save; the scene owns talking and joining.
 */

/** Idle and walk, plus every sleep pose a sheet might carry. */
export const CAMP_RESIDENT_ANIMATIONS: readonly string[] = ['Idle', 'Walk', ...SLEEP_POSE_ANIMATIONS];

/**
 * How far a resident's frames reach, from its sheet's manifest: every
 * animation a resident plays, so a tail swung on the walk or a long body
 * lying asleep counts as much as the idle pose. A sheet with none of them
 * (the placeholder) counts as the 32px frame it draws.
 */
export function residentExtent(manager: Pick<PokemonSpriteManager, 'getFrameSize'>): CampExtent {
    const frames = CAMP_RESIDENT_ANIMATIONS
        .map(name => manager.getFrameSize(name))
        .filter((size): size is [number, number] => size !== null);
    return campExtentOf(frames.length > 0 ? frames : [[32, 32]]);
}

function bubbleRect(bubble: SpeechBubble): CampRect {
    const m = bubble.metrics();
    return { x: m.boxLeft, y: m.boxTop, w: m.boxW, h: m.boxH };
}

const LETTERS = [
    { text: 'z', size: 6 },
    { text: 'z', size: 7 },
    { text: 'Z', size: 9 },
] as const;

export interface CampResidentsDeps {
    load(spriteId: string, species: string, opts: { shiny: boolean; animations: readonly string[] }): Promise<PokemonSpriteManager | undefined>;
    current(): boolean;
    reducedMotion(): boolean;
    zoom(): number;
    translate(key: string): string;
    /** Called when a resident is busy talking: nobody wanders off mid-line. */
    talking(): boolean;
    /** Whether this resident may stand in the camp's water (`campSwims`). */
    swims(entry: PmdRosterEntry): boolean;
}

/** What `__pmdTestApi.campResidents()` reads back. */
export interface CampResidentReport {
    readonly id: string;
    readonly species: string;
    readonly x: number;
    readonly y: number;
    readonly asleep: boolean;
    readonly walking: boolean;
    readonly bubble: string | null;
    /** Where every frame it can show is drawn, standing where it is now. */
    readonly drawn: CampRect;
    /** Its bubble's frame box as drawn (slide included), or null when silent. */
    readonly bubbleBox: CampRect | null;
}

interface Resident {
    readonly entry: PmdRosterEntry;
    readonly driver: PMDAnimationDriver;
    readonly sprite: Phaser.GameObjects.Sprite;
    readonly shadow: Phaser.GameObjects.Sprite;
    readonly home: CampPoint;
    /** How far its frames reach: its whole drawing and bubble stay on the painting. */
    readonly extent: CampExtent;
    /** Where it may stroll: the player's ground, plus the water for a swimmer. */
    readonly reach: ReadonlySet<string>;
    /** The sheet it draws from; its eviction takes the resident down. */
    readonly manager: PokemonSpriteManager;
    at: CampPoint;
    facing: Direction8;
    asleep: boolean;
    walking?: Phaser.Tweens.Tween;
    target?: CampPoint;
    letters: Phaser.GameObjects.Text[];
    bubble?: SpeechBubble;
    bubbleText: string | null;
    bubbleTimer?: Phaser.Time.TimerEvent;
}

const FACINGS: readonly Direction8[] = ['down', 'down-left', 'left', 'up-left', 'up', 'up-right', 'right', 'down-right'];

export class CampResidents {
    private readonly residents = new Map<string, Resident>();
    private readonly reach: ReadonlySet<string>;
    private readonly swimReach: ReadonlySet<string>;
    private readonly rand: () => number;
    private wanderTimer?: Phaser.Time.TimerEvent;
    private chatterTimer?: Phaser.Time.TimerEvent;
    private dead = false;
    private readonly tick = (time: number): void => this.update(time);
    /**
     * An atlas a resident draws from was evicted. The next scene's entry
     * sweeps every sheet but the leader's (`unloadAllExcept`, the square's
     * and a dungeon's) while this scene, on its way out, still updates for a
     * frame, and a sprite stepping its animation onto a destroyed frame threw
     * in the game loop (seen leaving a camp of ten Groudon for the square).
     * The camp is leaving anyway: those residents go now. An eviction
     * destroys the sheet's manager before it removes the atlas, so a
     * resident whose manager is no longer ready is one whose frames are gone.
     */
    private readonly textureRemoved = (): void => {
        for (const [id, r] of [...this.residents.entries()]) {
            if (!r.manager.isReady()) this.remove(id);
        }
    };

    private constructor(
        private readonly scene: Phaser.Scene,
        private readonly ground: CampGround,
        private readonly deps: CampResidentsDeps,
        seed: number,
    ) {
        this.reach = campReach(ground);
        this.swimReach = campSwimReach(ground, this.reach);
        this.rand = campRandom(seed ^ 0x5bd1e995);
    }

    /**
     * Stand the camp's residents up: at most `BALANCE.camps.residentsShown`,
     * newest first, as many as the ground has room for. Seeded by the camp
     * and the day, so a camp looks the same all day and different tomorrow.
     */
    static async mount(
        scene: Phaser.Scene,
        ground: CampGround,
        entries: readonly PmdRosterEntry[],
        deps: CampResidentsDeps,
        seedKey: string,
    ): Promise<CampResidents | null> {
        const seed = hashString(seedKey);
        const camp = new CampResidents(scene, ground, deps, seed);
        const shown = entries.slice(0, BALANCE.camps.residentsShown);
        const loaded = await Promise.all(shown.map(async (entry, index) => {
            try {
                const manager = await deps.load(getPMDSpriteInfo(entry.species).spriteId, entry.species, {
                    shiny: entry.shiny === true,
                    animations: CAMP_RESIDENT_ANIMATIONS,
                });
                return manager ? { entry, manager, extent: residentExtent(manager), swims: deps.swims(entry), index } : null;
            } catch {
                return null;
            }
        }));
        if (!deps.current()) return null;
        // Placed by size, once every frame size is known: the biggest first,
        // each only where its widest frame and its bubble stay on the painting.
        const rows = loaded.filter((row): row is NonNullable<typeof row> => row !== null);
        const spots = campCast(ground, rows.map(row => row.extent), seed, rows.map(row => row.swims));
        const placed = rows.flatMap((row, i) => (spots[i] ? [{ ...row, spot: spots[i]! }] : []));
        for (const row of placed) camp.stand(row.entry, row.manager, row.spot, row.extent, row.swims, row.index);
        camp.start();
        return camp;
    }

    private stand(
        entry: PmdRosterEntry,
        manager: PokemonSpriteManager,
        spot: CampPoint,
        extent: CampExtent,
        swims: boolean,
        index: number,
    ): void {
        const driver = new PMDAnimationDriver(this.scene, manager);
        const { sprite, shadow } = driver.initSprites(spot.x, spot.y);
        driver.ensureAnimations();
        const facing = FACINGS[Math.floor(this.rand() * FACINGS.length)];
        const every = BALANCE.camps.sleeperOneIn;
        // A sleeper's "zzZ" floats up and to its right: it sleeps only where
        // those stay on the painting too.
        const sleepy = every > 0 && index % every === every - 1 &&
            SLEEP_POSE_ANIMATIONS.some(name => driver.hasAnimationInManifest(name)) &&
            campLettersFit(spot, extent, this.ground);
        if (sleepy) driver.setAsleep(true);
        driver.setIdle(facing);
        sortMonByFeet(sprite, shadow);
        const letters = sleepy
            ? LETTERS.map(letter => addWorldText(this.scene, this.deps.zoom(), spot.x, spot.y, letter.text, letter.size, { color: '#e8ecff' })
                .setOrigin(0.5, 1)
                .setDepth(DISTRICT_DEPTHS.above + 1))
            : [];
        this.residents.set(entry.id, {
            entry, driver, sprite, shadow, home: spot, extent, reach: swims ? this.swimReach : this.reach, manager, at: spot, facing, asleep: sleepy, letters, bubbleText: null,
        });
    }

    private start(): void {
        this.scene.events.on(Phaser.Scenes.Events.UPDATE, this.tick);
        this.scene.events.once(Phaser.Scenes.Events.SHUTDOWN, this.destroy);
        this.scene.events.once(Phaser.Scenes.Events.DESTROY, this.destroy);
        this.scene.textures?.on?.(Phaser.Textures.Events.REMOVE, this.textureRemoved);
        if (!this.deps.reducedMotion()) {
            this.wanderTimer = this.scene.time.addEvent({
                delay: BALANCE.camps.wanderMs,
                loop: true,
                callback: () => this.wander(),
            });
        }
        this.chatterTimer = this.scene.time.addEvent({
            delay: BALANCE.camps.chatterGapMs,
            loop: true,
            callback: () => this.chatter(),
        });
        this.update(this.scene.time?.now ?? 0);
    }

    /** Ids, sprites and spots of every resident on the ground now. */
    report(): CampResidentReport[] {
        return [...this.residents.values()].map(r => ({
            id: r.entry.id,
            species: r.entry.species,
            x: Math.round(r.sprite.x),
            y: Math.round(r.sprite.y),
            asleep: r.asleep,
            walking: !!r.walking,
            bubble: r.bubbleText,
            drawn: campDrawnBox({ x: r.sprite.x, y: r.sprite.y }, r.extent),
            bubbleBox: r.bubble ? bubbleRect(r.bubble) : null,
        }));
    }

    entry(id: string): PmdRosterEntry | undefined {
        return this.residents.get(id)?.entry;
    }

    /** Where each resident stands right now — the walk-up prompt's targets. */
    targets(): { id: string; x: number; y: number }[] {
        return [...this.residents.values()].map(r => ({ id: r.entry.id, x: r.sprite.x, y: r.sprite.y }));
    }

    /**
     * Stop and look at the leader, waking if asleep (somebody came to talk).
     * The returned call lets it go back to what it was doing.
     */
    attend(id: string, leader: CampPoint): () => void {
        const r = this.residents.get(id);
        if (!r) return () => undefined;
        this.halt(r);
        const wasAsleep = r.asleep;
        if (wasAsleep) this.setAsleep(r, false);
        r.facing = deltaToDir(leader.x - r.sprite.x, leader.y - r.sprite.y);
        r.driver.setIdle(r.facing);
        return () => {
            if (this.dead || !this.residents.has(id)) return;
            if (wasAsleep) this.setAsleep(r, true);
        };
    }

    /** It joined the party: it leaves the camp with the player. */
    remove(id: string): void {
        const r = this.residents.get(id);
        if (!r) return;
        this.halt(r);
        this.closeBubble(r);
        for (const letter of r.letters) letter.destroy();
        r.sprite.destroy();
        r.shadow.destroy();
        this.residents.delete(id);
    }

    private setAsleep(r: Resident, asleep: boolean): void {
        r.asleep = asleep;
        r.driver.setAsleep(asleep);
        r.driver.setIdle(r.facing);
        for (const letter of r.letters) letter.setVisible(asleep);
    }

    private halt(r: Resident): void {
        if (!r.walking) return;
        r.walking.stop();
        r.walking = undefined;
        r.target = undefined;
        r.at = { x: Math.round(r.sprite.x), y: Math.round(r.sprite.y) };
        r.driver.setIdle(r.facing);
    }

    /** One beat: about half the awake, idle residents take a short stroll. */
    private wander(): void {
        if (this.dead || this.deps.talking()) return;
        const residents = [...this.residents.values()];
        for (const r of residents) {
            if (r.asleep || r.walking || r.bubble || this.rand() < 0.5) continue;
            const others = residents.filter(o => o !== r).map(o => o.target ?? o.at);
            const next = campWanderTarget(r.at, r.home, BALANCE.camps.wanderRadiusPx, this.ground, r.reach, others, this.rand, r.extent);
            if (!next) continue;
            const distance = Math.hypot(next.x - r.at.x, next.y - r.at.y);
            r.facing = deltaToDir(next.x - r.at.x, next.y - r.at.y);
            r.driver.playWalk(r.facing);
            r.target = next;
            r.walking = this.scene.tweens.add({
                targets: [r.sprite, r.shadow],
                x: next.x,
                y: next.y,
                duration: Math.max(300, (distance / BALANCE.camps.walkPxPerSec) * 1000),
                ease: 'Linear',
                onComplete: () => {
                    r.walking = undefined;
                    r.target = undefined;
                    r.at = next;
                    if (!this.dead) r.driver.setIdle(r.facing);
                },
            });
        }
    }

    /**
     * Somebody says something. An awake resident with a neighbour in range
     * turns to it first, so it reads as two friends talking; alone, it just
     * thinks out loud.
     */
    private chatter(): void {
        if (this.dead || this.deps.talking()) return;
        const awake = [...this.residents.values()].filter(r => !r.asleep && !r.walking && !r.bubble);
        // Only one whose bubble stays on the painting speaks (doc 65 §5).
        const speakers = awake.filter(r => campBubbleFits(r.at, r.extent, this.ground));
        if (speakers.length === 0) return;
        const speaker = speakers[Math.floor(this.rand() * speakers.length)];
        const friend = awake.find(o => o !== speaker &&
            Math.hypot(o.sprite.x - speaker.sprite.x, o.sprite.y - speaker.sprite.y) <= BALANCE.camps.chatterRadiusPx);
        if (friend) {
            speaker.facing = deltaToDir(friend.sprite.x - speaker.sprite.x, friend.sprite.y - speaker.sprite.y);
            speaker.driver.setIdle(speaker.facing);
            friend.facing = deltaToDir(speaker.sprite.x - friend.sprite.x, speaker.sprite.y - friend.sprite.y);
            friend.driver.setIdle(friend.facing);
        }
        const line = Math.floor(this.rand() * CAMP_CHATTER_LINES) + 1;
        this.say(speaker, this.deps.translate(`story.camp.chatter.${line}`));
    }

    private say(r: Resident, text: string): void {
        this.closeBubble(r);
        r.bubble = createSpeechBubble(this.scene, text, {
            zoom: this.deps.zoom(),
            textSizeWorldPx: 8,
            depth: 62,
            maxWidthPx: 96,
            reducedMotion: this.deps.reducedMotion(),
            bounds: { left: 0, right: this.ground.width },
        });
        r.bubbleText = text;
        this.placeBubble(r);
        r.bubbleTimer = this.scene.time.delayedCall(BALANCE.camps.chatterBubbleMs, () => this.closeBubble(r));
    }

    private closeBubble(r: Resident): void {
        r.bubbleTimer?.destroy();
        r.bubbleTimer = undefined;
        r.bubble?.destroy();
        r.bubble = undefined;
        r.bubbleText = null;
    }

    private head(r: Resident): number {
        const height = liveDisplayHeight(r.sprite);
        return height === null ? r.sprite.y - 16 : r.sprite.y - height / 2;
    }

    /**
     * Over the speaker's head, and never past the painting: the bubble
     * slides sideways to stay on it (`bounds`). Only a speaker with
     * `CAMP_BUBBLE` clear over its head speaks, so the bubble never needs to
     * come down over its frame; if a larger text size makes the bubble
     * taller than that, it does rather than leave the painting.
     */
    private placeBubble(r: Resident): void {
        if (!r.bubble) return;
        const tip = Math.round(this.head(r) - CAMP_BUBBLE.gap);
        r.bubble.setPosition(Math.round(r.sprite.x), Math.max(tip, Math.ceil(r.bubble.extent().height)));
    }

    private update(time: number): void {
        if (this.dead) return;
        const reduced = this.deps.reducedMotion();
        for (const r of this.residents.values()) {
            if (!r.sprite.active) continue;
            if (r.walking) sortMonByFeet(r.sprite, r.shadow);
            if (r.bubble) this.placeBubble(r);
            if (r.asleep && r.letters.length > 0) {
                const top = this.head(r);
                r.letters.forEach((letter, index) => {
                    const at = sleeperLetter(index, time, reduced);
                    letter.setPosition(Math.round(r.sprite.x + 6 + at.dx), Math.round(top + 4 + at.dy)).setAlpha(at.alpha);
                });
            }
        }
    }

    readonly destroy = (): void => {
        if (this.dead) return;
        this.dead = true;
        this.scene.events.off(Phaser.Scenes.Events.UPDATE, this.tick);
        this.scene.events.off(Phaser.Scenes.Events.SHUTDOWN, this.destroy);
        this.scene.events.off(Phaser.Scenes.Events.DESTROY, this.destroy);
        this.scene.textures?.off?.(Phaser.Textures.Events.REMOVE, this.textureRemoved);
        this.wanderTimer?.destroy();
        this.chatterTimer?.destroy();
        for (const id of [...this.residents.keys()]) this.remove(id);
    };
}
