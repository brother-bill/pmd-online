import type Phaser from 'phaser';
import { PMDAnimationDriver } from '../../../../shared/lib/pokemon-sprite/pmd-animation-driver';
import type { IntendedSpritePolicy } from '../../../../shared/lib/pokemon-sprite/pmd-animation-driver';
import type { Direction8 } from '../../../../shared/types/grid';
import type { PokemonLoaderService } from '../../../../shared/lib/pokemon-sprite/pokemon-loader.service';
import {
    peerSpriteIdentity,
    peerSpriteVariant,
} from '../../../../shared/lib/sprites/sprite-variant';
import type { PeerPresence } from '../../../multiplayer/services/party-session.service';
import { peerFacing } from '../../../multiplayer/lib/presence-pose';
import { HUB_NPC_ANIMATIONS } from '../../../../shared/config/sprite-animation-sets';
import { getPMDSpriteInfo } from '../../../../shared/lib/pokemon-data';
import { parseAccessoryIds } from '../../../../shared/config/accessories.config';
import { PMD_INFO } from '../../../../shared/config/ui-colours.config';
import { BALANCE } from '../../../../shared/config/balance.config';
import type { GhostLabelView } from './town-peers';

/**
 * A peer's body, drawn in the room you are BOTH standing in (doc 10 §2) — a
 * party-mate, or in a world a stranger too (doc 50 §7.1).
 *
 * This was `DistrictScene`'s private ghost reconcile until the Stadium needed
 * one too (owner 2026-09-21: "players aren't able to see each other in there").
 * The club is not a district — it is a painted room, not a tilemap, and it does
 * not extend `DistrictScene` — so the choice was a second copy of the reconcile
 * or one layer both rooms mount. This is the layer; the districts call it and
 * so does `ClubScene`, and neither of them owns a `Map<peerId, ghost>` any more.
 *
 * What a room still says for itself is only what differs between rooms: how big
 * a body is drawn (`scale` — a district is scale 1 under a camera zoomed to 3,
 * the club is scale 3 at zoom 1), how its floating name label is rastered
 * (`addLabel`, each room's own crisp-text factory at its own zoom) and what row
 * a body sorts into (`sort` — `sortMonByFeet` outdoors, `sortClubActor` in the
 * club). Everything else — reconcile, the species-change rebuild, the lerp, the
 * warp, the walk/idle animation edges, the accessory push — is the same
 * question everywhere and is answered once, here.
 *
 * Deliberately `import type Phaser` only, like `district-plumbing`: nothing
 * here reaches a Phaser runtime symbol (the lerp and the distance are plain
 * arithmetic, not `Phaser.Math`), so a spec can drive the whole reconcile
 * against scene doubles without booting the bundle under jsdom.
 */

/** The bits of a body this layer moves. */
export interface GhostSprite {
    x: number;
    y: number;
    depth: number;
    setPosition(x: number, y: number): unknown;
    setAlpha(alpha: number): unknown;
    setScale(scale: number): unknown;
    setDepth(depth: number): unknown;
    destroy(): unknown;
    /** Phaser's own; a spec double may leave them out (it is then never hit). */
    visible?: boolean;
    active?: boolean;
    getBounds?(): { x: number; y: number; width: number; height: number };
}

/** A ghost's drawn box, in WORLD px: what a click or a tap on it hits. */
export interface GhostBox {
    left: number;
    top: number;
    right: number;
    bottom: number;
}

/** The drawn box of a ghost's body, or null when nothing of it is drawn. */
export function drawnGhostBox(sprite: Pick<GhostSprite, 'visible' | 'active' | 'getBounds'>): GhostBox | null {
    if (sprite.visible === false || sprite.active === false || typeof sprite.getBounds !== 'function') return null;
    const bounds = sprite.getBounds();
    if (!(bounds.width > 0) || !(bounds.height > 0)) return null;
    return { left: bounds.x, top: bounds.y, right: bounds.x + bounds.width, bottom: bounds.y + bounds.height };
}

/**
 * What a click or a tap on a walker hits (a peer's ghost, your own walker):
 * its drawn box less the frame's margins (`BALANCE.clickWalk.walkerHitInset`),
 * so the body is hit and not the empty air round it. The card still anchors
 * on the whole drawn box (`drawnGhostBox`). Null when nothing is drawn.
 */
export function walkerHitBox(sprite: Pick<GhostSprite, 'visible' | 'active' | 'getBounds'>): GhostBox | null {
    const box = drawnGhostBox(sprite);
    if (!box) return null;
    const inset = BALANCE.clickWalk.walkerHitInset;
    const width = box.right - box.left;
    const height = box.bottom - box.top;
    return {
        left: box.left + width * inset.side,
        right: box.right - width * inset.side,
        top: box.top + height * inset.top,
        bottom: box.bottom - height * inset.bottom,
    };
}

/** `point` is inside `box`, edges included. */
export function inGhostBox(point: { x: number; y: number }, box: GhostBox | null): boolean {
    return !!box && point.x >= box.left && point.x <= box.right && point.y >= box.top && point.y <= box.bottom;
}

/**
 * The peer whose body holds `point` (world px, `walkerHitBox`), or null.
 * Where two overlap, the one drawn on top (the higher depth, the later on
 * a tie): the body the player sees under the pointer is the one they meant.
 */
export function ghostAtPoint(
    point: { x: number; y: number },
    bodies: Iterable<readonly [string, Pick<GhostSprite, 'depth' | 'visible' | 'active' | 'getBounds'>]>,
): string | null {
    let hit: string | null = null;
    let hitDepth = -Infinity;
    for (const [peerId, sprite] of bodies) {
        if (!inGhostBox(point, walkerHitBox(sprite))) continue;
        if (sprite.depth >= hitDepth) {
            hit = peerId;
            hitDepth = sprite.depth;
        }
    }
    return hit;
}

interface GhostShadow {
    x: number;
    y: number;
    depth: number;
    setAlpha(alpha: number): unknown;
    setScale(scale: number): unknown;
    setDepth(depth: number): unknown;
    destroy(): unknown;
}

/**
 * A floating name label: positioned, re-worded and re-coloured as presence
 * changes (a party tag lands, a peer joins our party), destroyed with its body.
 */
export interface GhostLabel {
    setPosition(x: number, y: number): unknown;
    setText(text: string): unknown;
    setColor(colour: string): unknown;
    destroy(): unknown;
    /** Phaser's own (a text hung from its bottom edge); a spec double may leave them out. */
    y?: number;
    displayHeight?: number;
}

interface PeerGhost {
    species: string;
    /** Species + coat the body was built in (`peerSpriteIdentity`). */
    identity: string;
    sprite: GhostSprite;
    shadow: GhostShadow;
    label: GhostLabel;
    /** What the label shows now — rewritten only when it changes (a re-raster). */
    labelView: GhostLabelView;
    driver: PMDAnimationDriver;
    direction: Direction8;
    walking: boolean;
    /** What this body is WEARING, as the driver accepted it — see `snapshot`. */
    accessories: string[];
}

/** What a room says about its own ghosts. */
export interface PeerGhostOptions {
    /**
     * Sprite scale for a ghost body. A district draws Pokémon at 1 under a
     * camera zoomed to 3; the club is a painting at zoom 1 and draws them at 3.
     */
    scale?: number;
    /** How far above the sprite's origin the name label hangs, in WORLD px. */
    labelDy: number;
    /**
     * Build the name label. The room's own text factory, because the raster
     * rule depends on the camera zoom it will be read at (`addWorldText`).
     */
    addLabel(x: number, y: number, view: GhostLabelView): GhostLabel;
    /**
     * What a peer's label says and in which colour, asked on every presence
     * tick so the name and the party tag follow presence (doc 50 §7a.3). The
     * bare name in `PMD_INFO` by default.
     */
    labelFor?(peer: PeerPresence): GhostLabelView;
    /** Put this body on its row — the room's own y-sort. */
    sort(sprite: GhostSprite, shadow: GhostShadow): void;
    /** Animation set to load a ghost with; the hub NPC set by default. */
    animations?: readonly string[];
    /** Omit to retain fallback art; intended-only waits for the peer's own frame. */
    readinessPolicy?: IntendedSpritePolicy;
    /** Is the room still open? A sheet that lands after it closed is dropped. */
    isActive(): boolean;
    /**
     * A body just arrived — for whatever the room hangs off one. The club
     * mirrors it into its polished floor; a district does nothing.
     *
     * Paired with `onDespawn`, and the pairing is the point: a room that
     * registers a per-ghost object here MUST be told when that ghost goes, or
     * it is left holding a destroyed sprite it still reads every frame.
     *
     * The `driver` comes along because a body is not only its sprite: the club
     * mirrors what a teammate is WEARING too, and the hat is the driver's
     * (`accessoryImages`), not the body sprite's.
     */
    onSpawn?(peerId: string, sprite: GhostSprite, driver: PMDAnimationDriver): void;
    /** That body is gone — drop anything `onSpawn` hung off it. */
    onDespawn?(peerId: string): void;
}

/** Ghost body alpha — present, but clearly not the thing you control. */
const GHOST_ALPHA = 0.85;
const GHOST_SHADOW_ALPHA = 0.4;

/** Where a ghost stands after one frame of easing, and whether it got there by a warp. */
export interface GhostEaseStep {
    readonly x: number;
    readonly y: number;
    readonly warped: boolean;
}

/**
 * One frame of a town ghost's glide toward its peer's last report: the share
 * of the gap `BALANCE.townGhostEaseShare` closes per
 * `townGhostEaseFrameMs`, scaled to this frame's `deltaMs` so the glide is
 * the same at any frame rate. A gap wider than `townGhostWarpPx` is a warp (a
 * scene change, a visit swap moves a peer further in one presence tick than
 * any walk can, and easing across that reads as a body skating over the map),
 * and the ghost snaps there instead. World px, so it is the same distance in
 * a district, the plot and the club.
 *
 * Pure and exported for its spec: the 2D body is placed with it, and the
 * camp's and the house's 3D views draw that same body's position
 * (`PeerGhostLayer.drawn`), so there is one glide, not two.
 */
export function easeGhostToward(
    from: { readonly x: number; readonly y: number },
    to: { readonly x: number; readonly y: number },
    deltaMs: number,
): GhostEaseStep {
    const dx = to.x - from.x;
    const dy = to.y - from.y;
    if (dx * dx + dy * dy > BALANCE.townGhostWarpPx * BALANCE.townGhostWarpPx) return { x: to.x, y: to.y, warped: true };
    const frames = Number.isFinite(deltaMs) && deltaMs > 0 ? deltaMs / BALANCE.townGhostEaseFrameMs : 0;
    const share = 1 - Math.pow(1 - BALANCE.townGhostEaseShare, frames);
    return { x: from.x + dx * share, y: from.y + dy * share, warped: false };
}

/** A ghost's body as it is drawn this frame: what a 3D view of the same room draws for it. */
export interface DrawnGhost {
    readonly x: number;
    readonly y: number;
    readonly direction: Direction8;
    readonly walking: boolean;
}

export class PeerGhostLayer {
    private readonly ghosts = new Map<string, PeerGhost>();
    /** Identity (species + coat) loading per peer; a changed one may supersede it. */
    private readonly loading = new Map<string, string>();
    /** Newest presence row per peer, used to reject a late old-species atlas. */
    private readonly wanted = new Map<string, PeerPresence>();
    /**
     * Identity whose sheet did not arrive, per peer. Not asked for again
     * while that peer stays in the room as that identity: `render` runs every
     * presence tick, and a retry there was a fresh CDN request per tick for
     * as long as the sheet kept failing (and a scene loader that never went
     * idle). A new leader or coat, leaving and coming back, or re-entering
     * the room asks again — the room's own rule for its cast and avatar,
     * "one body short this visit".
     */
    private readonly failed = new Map<string, string>();
    /** A re-entered room must never adopt a previous visit's pending load. */
    private generation = 0;

    constructor(
        private readonly scene: Phaser.Scene,
        private readonly loader: PokemonLoaderService,
        private readonly opts: PeerGhostOptions,
    ) {}

    /** How many bodies are on screen — the shutdown/idle guard reads it. */
    get size(): number {
        return this.ghosts.size;
    }

    /**
     * Who this room believes is standing in it, for `__pmdTestApi.worldGhosts()`.
     *
     * The two-client harness (`scripts/mp-two-clients.mjs`) can only ask a
     * client what it SEES, and until now the only thing it could ask about was
     * the square (`hubGhosts`, a Map private to `HubWorldScene`). Every other
     * shared room — the three districts, the plot, and now the Stadium — was
     * unaskable, which is a large part of why the club could ship without
     * anyone noticing it had no ghosts at all.
     *
     * `accessories` is what this body is actually WEARING — the ids the driver
     * accepted, not the string that arrived on the wire. A probe that compared
     * wire to wire would pass while every hat in the room was still in the
     * wardrobe (owner 2026-09-22: "is it replicated to other players for them
     * to see too?"), so the harness asks the body instead.
     */
    snapshot(): {
        peerId: string;
        x: number;
        y: number;
        depth: number;
        direction: string;
        walking: boolean;
        species: string;
        accessories: string[];
        /** The label as drawn — the name, and any party tag (doc 50 §7a.3). */
        label: string;
    }[] {
        return [...this.ghosts.entries()].map(([peerId, ghost]) => ({
            peerId,
            x: ghost.sprite.x,
            y: ghost.sprite.y,
            depth: ghost.sprite.depth,
            direction: ghost.direction,
            walking: ghost.walking,
            species: ghost.species,
            accessories: [...ghost.accessories],
            label: ghost.labelView.text,
        }));
    }

    /**
     * Reconcile the bodies on screen against the peers reported HERE.
     *
     * Deliberately simpler than the dungeon's interpolation buffer: a room you
     * stand and talk in is not a floor where a mispredicted step costs a turn,
     * so a direct lerp reads fine and is a third of the code.
     *
     * `deltaMs` is the game time since the last call (the scene's `update`
     * delta), which keeps the glide frame-rate independent
     * (`easeGhostToward`); left out, it is one 60 fps frame.
     */
    render(peers: readonly PeerPresence[], deltaMs: number = BALANCE.townGhostEaseFrameMs): void {
        const present = new Set(peers.map(peer => peer.peerId));
        for (const peer of peers) this.wanted.set(peer.peerId, peer);
        for (const peerId of this.wanted.keys()) {
            if (!present.has(peerId)) this.wanted.delete(peerId);
        }
        for (const peerId of this.failed.keys()) {
            if (!present.has(peerId)) this.failed.delete(peerId);
        }
        for (const [peerId, ghost] of this.ghosts) {
            if (present.has(peerId)) continue;
            this.destroyGhost(peerId, ghost);
            this.ghosts.delete(peerId);
        }

        for (const peer of peers) {
            let ghost = this.ghosts.get(peer.peerId);
            const identity = peerSpriteIdentity(peer, 'town');
            if (ghost && ghost.identity !== identity) {
                // A leader change needs a new body, not just a position update
                // — and so does a new coat on the same species (a shiny
                // made leader over a normal one).
                this.destroyGhost(peer.peerId, ghost);
                this.ghosts.delete(peer.peerId);
                ghost = undefined;
            }
            if (!ghost) {
                // A Wartortle request must not wait behind (or be vetoed by)
                // the Squirtle request it superseded. Both CDN loads may
                // finish, but only the identity still wanted may mount.
                if (this.loading.get(peer.peerId) === identity) continue;
                if (this.failed.get(peer.peerId) === identity) continue;
                this.loading.set(peer.peerId, identity);
                void this.spawn(peer);
                continue;
            }
            this.step(ghost, peer, deltaMs);
        }
    }

    /** One body, one presence tick. */
    private step(ghost: PeerGhost, peer: PeerPresence, deltaMs: number): void {
        ghost.accessories = ghost.driver.setAccessories(parseAccessoryIds(peer.accessories));
        // Ease toward the last reported position; a warp snaps instead.
        const { x, y } = easeGhostToward(ghost.sprite, peer, deltaMs);
        ghost.sprite.setPosition(x, y);
        ghost.shadow.x = x;
        ghost.shadow.y = y;
        ghost.label.setPosition(x, y - this.opts.labelDy);
        this.relabel(ghost, peer);
        // A teammate who walks past you has to pass BEHIND you and then in
        // front, the same as you do past them (W8).
        this.opts.sort(ghost.sprite, ghost.shadow);

        // By `hd` when the peer sends one, `dir` otherwise (doc 73 §4).
        const dir = peerFacing(peer) ?? ghost.direction;
        const moving = peer.mv === 1;
        if (moving && (!ghost.walking || dir !== ghost.direction)) {
            ghost.driver.playWalk(dir);
            ghost.walking = true;
        } else if (!moving && (ghost.walking || dir !== ghost.direction)) {
            ghost.driver.setIdle(dir);
            ghost.walking = false;
        }
        ghost.direction = dir;
    }

    private labelView(peer: PeerPresence): GhostLabelView {
        return this.opts.labelFor?.(peer) ?? { text: peer.name, colour: PMD_INFO };
    }

    private relabel(ghost: PeerGhost, peer: PeerPresence): void {
        const view = this.labelView(peer);
        if (view.text !== ghost.labelView.text) ghost.label.setText(view.text);
        if (view.colour !== ghost.labelView.colour) ghost.label.setColor(view.colour);
        ghost.labelView = view;
    }

    /**
     * A peer's body, built from the presence record that asked for it.
     *
     * The WHOLE record rather than five loose fields, because everything a
     * body wears or faces has to be true on the first frame it is drawn: a
     * ghost that spawns bare-headed and is dressed by the next `step` is a
     * visible pop, and a peer's hat is hidden for an `up` facing anyway
     * (`accessories.config`), so spawning everyone facing `down` and idle
     * could hide a wardrobe that had in fact arrived.
     */
    private async spawn(peer: PeerPresence): Promise<void> {
        const { peerId, species } = peer;
        const identity = peerSpriteIdentity(peer, 'town');
        const generation = this.generation;
        // Only a sheet that did not arrive (or a body that would not build)
        // is a failure; a load the room no longer wants is not.
        let failed = true;
        try {
            const spriteInfo = getPMDSpriteInfo(species);
            // A ghost WALKS (`render` plays it), so unlike a district's station
            // keepers it pays for the Walk atlas on purpose. Town coat: the
            // peer's shiny, never a mega (`peerSpriteVariant`).
            const manager = await this.loader.loadPokemon(this.scene, spriteInfo.spriteId, species, {
                ...peerSpriteVariant(peer, 'town'),
                animations: this.opts.animations ?? HUB_NPC_ANIMATIONS,
            });
            // The player may have walked out or evolved while the sprite
            // loaded. In the latter case a newer spawn owns the slot; release
            // this manager's scoped atlas claim before it can mount the old body.
            const latest = this.wanted.get(peerId);
            if (!manager) return;
            failed = false;
            if (
                generation !== this.generation ||
                !latest ||
                peerSpriteIdentity(latest, 'town') !== identity ||
                this.ghosts.has(peerId) ||
                !this.opts.isActive()
            ) {
                manager.destroy();
                return;
            }
            const driver = new PMDAnimationDriver(this.scene, manager, spriteInfo.spriteId, this.opts.readinessPolicy);
            const sprites = driver.initSprites(latest.x, latest.y);
            driver.ensureAnimations();
            const direction = peerFacing(latest) ?? 'down';
            driver.setIdle(direction);
            // Dressed before it is ever drawn.
            const accessories = driver.setAccessories(parseAccessoryIds(latest.accessories));
            const scale = this.opts.scale ?? 1;
            if (scale !== 1) {
                sprites.sprite.setScale(scale);
                sprites.shadow.setScale(scale);
            }
            sprites.sprite.setAlpha(GHOST_ALPHA);
            sprites.shadow.setAlpha(GHOST_SHADOW_ALPHA);
            this.opts.sort(sprites.sprite, sprites.shadow);
            const labelView = this.labelView(latest);
            const label = this.opts.addLabel(latest.x, latest.y - this.opts.labelDy, labelView);
            this.opts.onSpawn?.(peerId, sprites.sprite, driver);
            this.ghosts.set(peerId, {
                species,
                identity,
                sprite: sprites.sprite,
                shadow: sprites.shadow,
                label,
                labelView,
                driver,
                direction,
                walking: false,
                accessories,
            });
        } catch {
            /* a ghost sprite is flavor — the party sidebar still shows them */
            failed = true;
        } finally {
            if (generation === this.generation && this.loading.get(peerId) === identity) {
                this.loading.delete(peerId);
                const latest = this.wanted.get(peerId);
                if (failed && latest && peerSpriteIdentity(latest, 'town') === identity) {
                    this.failed.set(peerId, identity);
                }
            }
        }
    }

    private destroyGhost(peerId: string, ghost: PeerGhost): void {
        // Before the sprite dies, so a room reading it in `onDespawn` still can.
        this.opts.onDespawn?.(peerId);
        ghost.sprite.destroy();
        ghost.shadow.destroy();
        ghost.label.destroy();
    }

    /**
     * One peer's body and its driver, or undefined when they are not standing
     * here — what the room's chat layer hangs their bubble over (doc 23 §2).
     */
    body(peerId: string): { sprite: GhostSprite; driver: PMDAnimationDriver } | undefined {
        const ghost = this.ghosts.get(peerId);
        return ghost ? { sprite: ghost.sprite, driver: ghost.driver } : undefined;
    }

    /** The peer whose body is drawn at `point` (world px), or null (`ghostAtPoint`). */
    bodyAt(point: { x: number; y: number }): string | null {
        return ghostAtPoint(point, [...this.ghosts].map(([peerId, ghost]) => [peerId, ghost.sprite] as const));
    }

    /** One peer's body as drawn (world px), or null when it is not standing here or not drawn. */
    boxOf(peerId: string): GhostBox | null {
        const ghost = this.ghosts.get(peerId);
        return ghost ? drawnGhostBox(ghost.sprite) : null;
    }

    /**
     * The top edge of one peer's name label (world px), or null when it has
     * none drawn. Labels hang from their bottom edge (`labelDy` over the
     * body), and a readable label grows with the player's text size.
     */
    labelTop(peerId: string): number | null {
        const label = this.ghosts.get(peerId)?.label;
        if (typeof label?.y !== 'number' || typeof label.displayHeight !== 'number') return null;
        return label.y - label.displayHeight;
    }

    /**
     * One peer's body as drawn this frame (world px, the facing and walk it
     * plays), or undefined when none is standing here yet (its sheet still
     * loading, or never arrived). The plot's 3D frames read it, so the
     * camp's and the house's 3D views draw the same glide as the 2D room.
     */
    drawn(peerId: string): DrawnGhost | undefined {
        const ghost = this.ghosts.get(peerId);
        if (!ghost || ghost.sprite.active === false) return undefined;
        return { x: ghost.sprite.x, y: ghost.sprite.y, direction: ghost.direction, walking: ghost.walking };
    }

    /** Every drawn body's position (world px), by peer: where a walk-up to it measures from. */
    standing(): { peerId: string; x: number; y: number }[] {
        const out: { peerId: string; x: number; y: number }[] = [];
        for (const [peerId, ghost] of this.ghosts) {
            if (ghost.sprite.visible === false || ghost.sprite.active === false) continue;
            out.push({ peerId, x: ghost.sprite.x, y: ghost.sprite.y });
        }
        return out;
    }

    /** Every body gone — a session that ended, or a room that is closing. */
    destroyAll(): void {
        for (const [peerId, ghost] of this.ghosts) this.destroyGhost(peerId, ghost);
        this.ghosts.clear();
    }

    /**
     * …and forget the sheets still in flight, so a re-entered room does not
     * refuse to spawn a ghost whose previous fetch never resolved.
     */
    reset(): void {
        this.generation++;
        this.destroyAll();
        this.loading.clear();
        this.wanted.clear();
        this.failed.clear();
    }
}
