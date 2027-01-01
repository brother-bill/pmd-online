import type Phaser from 'phaser';
import { parseAccessoryLook } from '../../../shared/config/accessories.config';
import { tileToWorld } from '../../../shared/config/dungeon-grid/dungeon.config';
import { DUNGEON_ACTOR_ANIMATIONS } from '../../../shared/config/sprite-animation-sets';
import { addReadableWorldText } from '../../../shared/lib/canvas-text/screen-text-size';
import { reconcilePeerStatusRigs } from '../lib/badges/peer-status-rigs';
import type { StatusBadgeRig } from '../lib/badges/status-badge-rig';
import { PMDAnimationDriver } from '../../../shared/lib/pokemon-sprite/pmd-animation-driver';
import type { Direction8 } from '../../../shared/types/grid';
import type { PokemonLoaderService } from '../../../shared/lib/pokemon-sprite/pokemon-loader.service';
import { peerSpriteIdentity, peerSpriteVariant } from '../../../shared/lib/sprites/sprite-variant';
import { GhostStepQueue } from '../lib/ghost-step-queue';
import type { ParticleLoaderService } from '../lib/particle/particle-loader.service';
import type { PlayerEntityAdapter } from '../lib/turn-system';
import { getPMDMove, getPMDSpriteInfo, userMoveEffect } from '../../../shared/lib/pokemon-data';
import { standingAt, turnTo } from '../../../shared/lib/pokemon-sprite/view-turn';
import { MAX_MOVES } from '../../../shared/types/pokemon';
import type { FloorSyncService } from '../../multiplayer/services/floor-sync.service';
import type { PartySessionService, PeerPresence } from '../../multiplayer/services/party-session.service';

/**
 * Party presence on a dungeon floor (doc 10 §2), the half of it that is
 * drawn: a teammate's ghost, the round-wait '…' over anyone who spent their
 * allowance, and the status badge row over each ghost. Pulled out of
 * `DungeonScene` (audit PMD-05) the way `boss-floor.ts` was; the scene still
 * decides WHEN (its update loop, the presence throttle's callers) and keeps
 * the grid half — collision mirrors, enemy and escort drift — to itself.
 *
 * The broadcast half is `dungeonPresenceStatus`: what we tell the party
 * about ourselves on each presence tick.
 */

/** One teammate's ghost on this floor, keyed by peer id in `PartyPresence.ghosts`. */
export interface PartyGhost {
    sprite: Phaser.GameObjects.Sprite;
    shadow: Phaser.GameObjects.Sprite;
    species: string;
    /** Species + coat the SPRITE was built in (`peerSpriteIdentity`). */
    identity: string;
    driver: PMDAnimationDriver;
    direction: Direction8;
    walking: boolean;
    /** Peer's last reported mid-step flag — holds the walk cycle across a drained queue. */
    lastMv?: number;
    /** Their ordered steps, walked tile by tile (doc 55 §4.9) — a swing waits for it to drain. */
    steps: GhostStepQueue;
    /** The tile-space pose last written to the sprite, so an unchanged one is never rewritten. */
    drawn?: { x: number; y: number };
    /** A replayed swing owns the animation until its idle cue. */
    swinging?: boolean;
    fainting?: boolean;
    blinking?: boolean;
}

/** The slice of a teammate's presence a ghost is built and kept from. */
export type GhostPresence = Pick<
    PeerPresence,
    | 'peerId'
    | 'species'
    | 'x'
    | 'y'
    | 'hp'
    | 'dir'
    | 'mv'
    | 'mega'
    | 'fm'
    | 'il'
    | 'shiny'
    | 'lk'
    | 'sp'
    | 'gd'
    | 'mvs'
    | 'accessories'
    | 'inCutscene'
    | 'atStairs'
>;

/**
 * What presence borrows from the scene, as live reads (`bossFloorHost`'s
 * rule): every read is the scene as it stands, never a copy taken when the
 * collaborator was built.
 */
export interface PartyPresenceHost {
    /** The scene ghosts, markers and badge rows are drawn in. */
    readonly stage: Phaser.Scene;
    readonly pokemonLoader: Pick<PokemonLoaderService, 'loadPokemon'>;
    readonly particleLoader: Pick<ParticleLoaderService, 'preloadMoves'>;
    readonly session: Pick<PartySessionService, 'selfId' | 'peers'>;
    readonly floorSync: Pick<FloorSyncService, 'isSyncing' | 'roundPeers'>;
    /** Our own body, for the 'self' wait marker. */
    readonly selfSprite: Phaser.GameObjects.Sprite | undefined;
    /** A run is underway (the store's `dungeonActive`). */
    readonly dungeonActive: boolean;
    /** OUR boss intro is playing — live ghosts hide behind stand-ins. */
    readonly bossIntroActive: boolean;
    /**
     * A presence sample put a teammate on this tile. The monster house's
     * back-stop: the authoritative trigger is the per-step `peerMoved`.
     */
    peerSampledAt(tileX: number, tileY: number): void;
}

/** A presence species we can actually render (identity has loaded). */
export function isKnownSpecies(species: string | undefined): boolean {
    return !!species && species !== 'Unknown';
}

/** Presence's throttle: one broadcast and reconcile per this many ms. */
export const PRESENCE_TICK_MS = 100;

/** Where the leader stands, for `dungeonPresenceStatus`. */
export interface DungeonPresencePlace {
    /** Teammates' location lines name the dungeon (doc 69 §8.1). */
    dungeonId: string;
    floor: number;
    /** The leader's body is between two tiles. */
    midStep: boolean;
}

type LocalStatusPatch = Parameters<PartySessionService['updateLocalStatus']>[0];

/**
 * What we tell the party about ourselves on a presence tick (doc 10 §2):
 * position, HP, statuses and stages, and our REAL combat stats.
 */
export function dungeonPresenceStatus(
    adapter: Pick<
        PlayerEntityAdapter,
        'stats' | 'position' | 'direction' | 'statuses' | 'megaForme' | 'formeSpecies' | 'heldItem' | 'moves'
    >,
    place: DungeonPresencePlace,
): LocalStatusPatch {
    return {
        location: 'dungeon',
        dungeonId: place.dungeonId,
        floor: place.floor,
        hp: adapter.stats.hp,
        maxHp: adapter.stats.maxHp,
        x: adapter.position.x,
        y: adapter.position.y,
        dir: adapter.direction,
        mv: place.midStep ? 1 : 0,
        level: adapter.stats.level,
        // Owner-authoritative status/stage broadcast (doc 10 §2.1):
        // teammates' screens show our burn, the host resolves enemy
        // hits against our real stages
        st: (adapter.statuses ?? []).map(s => s.type).join(','),
        stg: Object.entries(adapter.stats.statStages)
            .filter(([, stage]) => stage !== 10)
            .map(([key, stage]) => `${key}:${stage}`)
            .join(','),
        // REAL combat stats (2026-07-27). The host resolves every
        // enemy hit on us against its RemotePeerEntity mirror, and
        // that mirror used to be a plain species-at-level clone — so
        // vitamins, held bands, IQ and mega forme were all invisible
        // to the damage that actually lands on us.
        atk: adapter.stats.atk,
        def: adapter.stats.def,
        spa: adapter.stats.spAtk,
        spd: adapter.stats.spDef,
        /** Mega forme suffix ('' = not mega) — stats above already
         *  reflect it; this drives the teammate's sprite + badge. */
        mega: adapter.megaForme ?? '',
        // A move's forme (Relic Song's Pirouette, '' = base): the stats
        // above already reflect it; teammates draw the ghost in its art and
        // the host types our mirror by it.
        fm: adapter.formeSpecies ?? '',
        // Illusion's guise (#6486, part 19, '' = none): teammates draw the
        // ghost as that species and their log calls us by it.
        il: adapter.stats.illusion?.species ?? '',
        // An ability swap's ability for the floor (#6486, part 17; '' = its
        // own): the host's mirror holds it for the enemy hits it resolves.
        ab: adapter.stats.abilityOverride ?? '',
        // The type AI Brooch gave it (doc 88 §8 EX-6g; '' = its own): the
        // host's mirror takes it for the enemy hits it resolves.
        ty: adapter.stats.typeShift?.to ?? '',
        // The held item's id ('' = none, doc 06 §3.12): the host's mirror
        // holds it before our first strike's combat sheet, so Gaggle Specs
        // draw the enemies from the first turn.
        hi: adapter.heldItem ?? '',
        // Teammates fetch these moves' particles before our first
        // cast reaches them (doc 51 §2)
        mvs: adapter.moves.join(','),
    };
}

/**
 * Illusion (#6486, part 19): the presence a teammate's ghost is drawn
 * from. While its leader wears a guise (`PeerPresence.il`, a species the
 * dex knows) the ghost is that species in its plain form, its shiny flag
 * kept and the leader's own look, spots and gender left off; otherwise the presence
 * as it came.
 */
export function ghostLook<T extends GhostPresence>(peer: T): T {
    return peer.il && isKnownSpecies(peer.il) ? { ...peer, species: peer.il, fm: '', mega: '', lk: 0, sp: 0, gd: 0 } : peer;
}

export class PartyPresence {
    /** Same-floor party ghosts (doc 10 §2 presence), keyed by peer id. */
    readonly ghosts = new Map<string, PartyGhost>();
    /** '…' markers over players who spent their round allowance ('self' | peerId). */
    readonly waitMarkers = new Map<string, Phaser.GameObjects.Text>();
    /** Status badge rows floated over teammate ghosts (presence-fed). */
    readonly statusRigs = new Map<string, StatusBadgeRig>();
    /** Peer id → the identity a spawn is loading (a newer one supersedes it). */
    private readonly loading = new Map<string, string>();
    /**
     * Peer id → the identity presence last asked for (`peerSpriteIdentity`)
     * and where they stand, so a late old-species/forme load is discarded.
     * The identity itself, never the fields it is made of: a copy of some of
     * them missed the look and the Spinda spots, so every load of a teammate
     * in either was discarded and their ghost was never drawn (player report
     * 2026-12-25).
     */
    private readonly wanted = new Map<string, { identity: string; x: number; y: number }>();
    /** Peer id → the species, forme and moveset whose particle sheets we already fetched. */
    private readonly movesPreloaded = new Map<string, string>();
    private lastTick = 0;

    constructor(private readonly host: PartyPresenceHost) {}

    /**
     * The presence throttle: true at most once per `PRESENCE_TICK_MS`, and
     * the caller broadcasts and reconciles on it.
     */
    tickDue(now: number): boolean {
        if (now - this.lastTick < PRESENCE_TICK_MS) return false;
        this.lastTick = now;
        return true;
    }

    /** Make the next frame a presence tick (restored vitals, a revive). */
    publishSoon(): void {
        this.lastTick = 0;
    }

    /** Per frame (not throttled): markers must track sprites smoothly. */
    frame(): void {
        this.driveGhosts();
        this.updateWaitMarkers();
        this.updateStatusMarkers();
    }

    /**
     * Bring the ghosts in line with the teammates presence puts on this
     * floor: forget the ones who left, rebuild one whose species or coat
     * changed, keep the rest on their reported pose, spawn the missing.
     */
    reconcile(presences: readonly GhostPresence[]): void {
        // Illusion (#6486, part 19): a teammate in a guise is drawn as it.
        const onFloor = presences.map(ghostLook);
        const present = new Set(onFloor.map(p => p.peerId));
        for (const peer of onFloor) {
            this.wanted.set(peer.peerId, {
                identity: peerSpriteIdentity(peer, 'dungeon'),
                x: peer.x,
                y: peer.y,
            });
            this.preloadPeerMoves(peer);
        }
        for (const peerId of this.wanted.keys()) {
            if (!present.has(peerId)) this.wanted.delete(peerId);
        }

        // Remove ghosts that left the floor/party
        for (const [peerId, ghost] of this.ghosts) {
            if (!present.has(peerId)) {
                ghost.sprite.destroy();
                ghost.shadow.destroy();
                this.ghosts.delete(peerId);
            }
        }

        for (const peer of onFloor) {
            const existing = this.ghosts.get(peer.peerId);
            const identity = peerSpriteIdentity(peer, 'dungeon');
            if (
                existing &&
                isKnownSpecies(peer.species) &&
                existing.identity !== identity
            ) {
                // Presence caught up with the peer's real species (a ghost
                // spawned off an early 'Unknown' payload renders as the
                // 0000/Substitute fallback forever), they mega-evolved, or
                // their coat arrived, or a move changed their forme (Relic
                // Song) — rebuild so the party sees the real body
                existing.sprite.destroy();
                existing.shadow.destroy();
                this.ghosts.delete(peer.peerId);
            } else if (existing) {
                const look = parseAccessoryLook(peer.accessories);
                existing.driver.setAccessories(look.ids, look.fit);
                // During boss intros the party is staged as cutscene
                // stand-ins — hide the live ghost so nobody appears twice
                const hidden = this.host.bossIntroActive || peer.inCutscene === 1;
                existing.sprite.setVisible(!hidden);
                existing.shadow.setVisible(!hidden);
                // Downed teammates read as knocked out; stairs-waiters read
                // as "parked" (both dimmed from the active 0.55)
                if (!existing.blinking && !existing.fainting) {
                    existing.sprite.setAlpha(peer.hp <= 0 ? 0.25 : peer.atStairs === 1 ? 0.4 : 0.55);
                }
                this.updateGhost(existing, peer.x, peer.y, peer.dir as Direction8, peer.mv);
                continue;
            }
            // Never spawn off a placeholder identity — wait for the peer's
            // presence to carry their real species instead of substituting
            if (!isKnownSpecies(peer.species)) continue;
            if (this.loading.get(peer.peerId) === identity) continue;
            this.loading.set(peer.peerId, identity);
            void this.spawnGhost(peer, identity);
        }
    }

    /**
     * Tear the floor's presence down: every ghost, pending spawn, marker and
     * badge row. The fetched movesets stay — they outlive a floor.
     */
    destroy(): void {
        for (const ghost of this.ghosts.values()) {
            ghost.sprite.destroy();
            ghost.shadow.destroy();
        }
        this.ghosts.clear();
        this.loading.clear();
        this.wanted.clear();
        for (const marker of this.waitMarkers.values()) marker.destroy();
        this.waitMarkers.clear();
        for (const rig of this.statusRigs.values()) rig.destroy();
        this.statusRigs.clear();
    }

    /**
     * Show (or hide) the round-wait '…' over `key`'s sprite. Public for the
     * test API's solo probe of its render (`forceWaitMarker`).
     */
    syncWaitMarker(
        key: string,
        sprite: Phaser.GameObjects.Sprite | undefined,
        show: boolean,
    ): void {
        const stage = this.host.stage;
        let marker = this.waitMarkers.get(key);
        if (!show || !sprite) {
            marker?.setVisible(false);
            return;
        }
        if (!marker) {
            marker = addReadableWorldText(stage, stage.cameras.main.zoom, sprite.x, sprite.y, '…', 10, {
                color: '#e6f2ff',
                stroke: '#20242c',
                // 3px at the old 10px font, in the 16px raster grid.
                strokeThickness: 5,
            })
                .setOrigin(0.5, 1)
                .setDepth(20)
                .setAlpha(0.9);
            // Gentle pulse so it reads as "waiting", not a stuck label
            stage.tweens.add({
                targets: marker,
                alpha: 0.45,
                duration: 800,
                yoyo: true,
                repeat: -1,
                ease: 'Sine.easeInOut',
            });
            this.waitMarkers.set(key, marker);
        }
        const at = standingAt(sprite, sprite.rotation ?? 0, 0, -sprite.displayHeight * 0.45);
        marker.setVisible(true).setPosition(at.x, at.y);
        turnTo(marker, sprite.rotation ?? 0);
    }

    /**
     * Fetch a teammate's moves' particle sheets as their ghost arrives (doc
     * 51 §2), once per moveset and forme, which can change a move's effect
     * (`userMoveEffect`). A sheet fetched on first play landed after the
     * damage number it belonged to.
     */
    private preloadPeerMoves({ peerId, species, fm, mvs }: GhostPresence): void {
        const key = `${species}|${fm ?? ''}|${mvs}`;
        if (!mvs || this.movesPreloaded.get(peerId) === key) return;
        this.movesPreloaded.set(peerId, key);
        const user = { species, ...(fm ? { formeSpecies: fm } : {}) };
        // A leader's moveset — anything longer is not one, and the rest
        // would be a stranger choosing what we download
        const moves = mvs.split(',').slice(0, MAX_MOVES).map(name => userMoveEffect(getPMDMove(name), user));
        void this.host.particleLoader.preloadMoves(this.host.stage, moves);
    }

    /**
     * The presence half of a teammate's ghost (doc 55 §4.9). Its walking is
     * the ordered step stream's (`onPeerStepped` → `GhostStepQueue`, drawn by
     * `driveGhosts`); presence is the back-stop — the facing and the idle
     * while no step is queued, and a snap when its tile and the queue's tail
     * have disagreed past `BALANCE.ghostStepDriftMs`.
     */
    private updateGhost(
        ghost: PartyGhost,
        tileX: number,
        tileY: number,
        reportedDir: Direction8 | undefined,
        reportedMv?: number,
    ): void {
        // Backstop only: the authoritative trigger is the per-step peerMoved
        // event (checkPeerMonsterHouse). Presence is a 100ms SAMPLE of the
        // latest position, so a peer who crossed the house between two
        // samples would never spring it here — this just catches a teammate
        // standing on it when we arrive.
        this.host.peerSampledAt(tileX, tileY);
        ghost.lastMv = reportedMv;
        ghost.steps.reconcile({ x: tileX, y: tileY });
        if (ghost.steps.behind > 0 || ghost.swinging) return;
        // Nothing queued: presence owns the facing and the idle. The swing's
        // own idle cue settles a swinging ghost (AttackTimeline).
        const idleDir = reportedDir ?? ghost.direction;
        if (ghost.walking && reportedMv !== 1) {
            ghost.walking = false;
            ghost.direction = idleDir;
            ghost.driver.setIdle(idleDir);
        } else if (!ghost.walking && idleDir !== ghost.direction) {
            ghost.direction = idleDir;
            ghost.driver.setIdle(idleDir);
        }
    }

    /**
     * Per frame: draw every ghost where its step queue says it is, and hold
     * the walk cycle while a step is in flight. A drained queue keeps the
     * cycle while presence still reports the peer mid-step (mv=1), so a step
     * that arrives a frame late continues the walk instead of flickering to
     * idle between tiles.
     */
    private driveGhosts(): void {
        for (const ghost of this.ghosts.values()) {
            const pose = ghost.steps.pose();
            if (!ghost.drawn || ghost.drawn.x !== pose.x || ghost.drawn.y !== pose.y) {
                ghost.drawn = { x: pose.x, y: pose.y };
                const x = tileToWorld(pose.x);
                const y = tileToWorld(pose.y);
                ghost.sprite.setPosition(x, y);
                ghost.shadow.setPosition(x, y);
            }
            // A replayed swing keeps its animation; the queue still moves
            // the body, so a step arriving mid-swing cannot cut the attack
            if (ghost.swinging) continue;
            if (pose.walking) {
                const dir = pose.facing ?? ghost.direction;
                if (!ghost.walking || dir !== ghost.direction) {
                    ghost.driver.playWalk(dir);
                    ghost.walking = true;
                    ghost.direction = dir;
                }
            } else if (ghost.walking && ghost.lastMv !== 1) {
                ghost.walking = false;
                ghost.driver.setIdle(ghost.direction);
            }
        }
    }

    private async spawnGhost(peer: GhostPresence, identity: string): Promise<void> {
        const { peerId, species } = peer;
        const stage = this.host.stage;
        try {
            const spriteInfo = getPMDSpriteInfo(species);
            // A teammate renders in their own coat — shiny, and their mega
            // art once evolved; the loader falls back to base art when the
            // CDN lacks the variant.
            // A ghost mirrors a peer, whose moveset we do not have, so it
            // takes the WIDE combatant set rather than a guessed narrow one
            // — anything else their emote names is repaired on demand.
            const manager = await this.host.pokemonLoader.loadPokemon(
                stage,
                spriteInfo.spriteId,
                species,
                { ...peerSpriteVariant(peer, 'dungeon'), animations: DUNGEON_ACTOR_ANIMATIONS },
            );
            const latest = this.wanted.get(peerId);
            if (!manager) return;
            if (
                !latest ||
                latest.identity !== identity ||
                this.ghosts.has(peerId)
            ) {
                // Never `manager.destroy()`: the loader shares this manager
                // with every caller of the same species, coat and set on the
                // floor, and destroying it freed their sheets under them. The
                // cache frees it at the scene's shutdown.
                return;
            }
            const driver = new PMDAnimationDriver(stage, manager);
            // A co-op teammate stands on the team's shadow (entity-shadow.config.ts).
            driver.setShadowTone('team');
            const sprites = driver.initSprites(tileToWorld(latest.x), tileToWorld(latest.y));
            driver.ensureAnimations();
            driver.setIdle('down');
            // Translucent so teammates never read as targetable entities
            sprites.sprite.setAlpha(0.55);
            sprites.shadow.setAlpha(0.3);
            this.ghosts.set(peerId, {
                sprite: sprites.sprite,
                shadow: sprites.shadow,
                species,
                identity,
                driver,
                direction: 'down',
                walking: false,
                // Starts where presence last put them; the stream walks it on
                steps: new GhostStepQueue({ now: () => stage.time.now }, { x: latest.x, y: latest.y }),
            });
        } finally {
            if (this.loading.get(peerId) === identity) {
                this.loading.delete(peerId);
            }
        }
    }

    /**
     * Round lockstep (doc 10 §3): a floating '…' over anyone — self
     * included — who has spent their round allowance and is waiting for
     * the rest of the party. Runs per frame so markers track sprites.
     */
    private updateWaitMarkers(): void {
        const { floorSync, session } = this.host;
        if (!floorSync.isSyncing()) {
            if (this.waitMarkers.size > 0) {
                for (const marker of this.waitMarkers.values()) marker.destroy();
                this.waitMarkers.clear();
            }
            return;
        }
        const done = new Map(
            floorSync.roundPeers().map(p => [p.peerId, p.spent >= p.allowance]),
        );

        this.syncWaitMarker(
            'self',
            this.host.selfSprite,
            done.get(session.selfId) === true && this.host.dungeonActive,
        );
        for (const [peerId, ghost] of this.ghosts) {
            this.syncWaitMarker(
                peerId,
                ghost.sprite,
                done.get(peerId) === true && ghost.sprite.visible,
            );
        }
        for (const key of [...this.waitMarkers.keys()]) {
            if (key !== 'self' && !this.ghosts.has(key)) {
                this.waitMarkers.get(key)?.destroy();
                this.waitMarkers.delete(key);
            }
        }
    }

    /**
     * Teammate status badges (doc 10 §2.1): presence carries each player's
     * active statuses and stat stages, so a burned or sleeping teammate reads
     * the same on every screen.
     *
     * The same `StatusBadgeRig` art the leader and every enemy use — the rule
     * and the reasoning live in `peer-status-rigs.ts`; this is the per-frame
     * call site.
     */
    private updateStatusMarkers(): void {
        reconcilePeerStatusRigs(
            this.host.stage,
            this.ghosts,
            this.host.session.peers(),
            this.statusRigs,
        );
    }
}
