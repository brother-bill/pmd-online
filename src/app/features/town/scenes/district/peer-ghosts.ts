import type Phaser from 'phaser';
import type { GuildEmblem } from '@singularity/pmd-contracts';
import { sameEmblem } from '../../ui/guild-emblem/guild-emblem-canvas';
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
import { formatAccessoryLook, parseAccessoryLook } from '../../../../shared/config/accessories.config';
import { PMD_INFO } from '../../../../shared/config/ui-colours.config';
import { BALANCE } from '../../../../shared/config/balance.config';
import type { GhostLabelView } from '../../../multiplayer/lib/town-peers';
import { GhostTrack } from '../../lib/ghost-motion/ghost-track';
import { ghostInView } from '../../lib/ghost-motion/ghost-view';
import type { GhostViewRect } from '../../lib/ghost-motion/ghost-view';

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
    /**
     * Phaser's texture frame. Read only to see that it is still there
     * (`ghostFrameGone`): typed loosely, since a spec double's is a string.
     */
    frame?: unknown;
    getBounds?(): { x: number; y: number; width: number; height: number };
    /** Phaser's emitter; a spec double may leave it out (`onGhostDestroyed`). */
    once?(event: string, fn: () => void): unknown;
    /**
     * Phaser's own. Called only by a layer that culls (`viewRect`), so a
     * room that does not cull may hand in a double without them.
     */
    setVisible?(visible: boolean): unknown;
    setActive?(active: boolean): unknown;
    /** Phaser's animation state, read by `snapshot` only; a spec double may leave it out. */
    anims?: { currentAnim?: { key: string } | null };
}

/**
 * The sprite's texture frame was destroyed under it (its atlas freed):
 * Phaser's `Frame.destroy` nulls `data`, and every size read after that
 * (`getBounds`, `displayWidth`) throws on `data.sourceSize` (Sentry
 * PMD-ONLINE 7879826284, a pointer moving over a peer's ghost).
 */
export function ghostFrameGone(sprite: Pick<GhostSprite, 'frame'>): boolean {
    const frame = sprite.frame;
    return frame === null || (typeof frame === 'object' && frame !== undefined && (frame as { data?: unknown }).data === null);
}

/**
 * Run `fn` once when Phaser destroys this ghost's body, whoever destroys it
 * (the scene's display list at shutdown, say): the map that holds the ghost
 * drops it there, so a hit test never reads a dead body.
 */
export function onGhostDestroyed(sprite: Pick<GhostSprite, 'once'>, fn: () => void): void {
    sprite.once?.('destroy', fn);
}

/** A ghost's drawn box, in WORLD px: what a click or a tap on it hits. */
export interface GhostBox {
    left: number;
    top: number;
    right: number;
    bottom: number;
}

/** The drawn box of a ghost's body, or null when nothing of it is drawn. */
export function drawnGhostBox(sprite: Pick<GhostSprite, 'visible' | 'active' | 'frame' | 'getBounds'>): GhostBox | null {
    if (sprite.visible === false || sprite.active === false || typeof sprite.getBounds !== 'function') return null;
    if (ghostFrameGone(sprite)) return null;
    const bounds = sprite.getBounds();
    if (!(bounds.width > 0) || !(bounds.height > 0)) return null;
    return { left: bounds.x, top: bounds.y, right: bounds.x + bounds.width, bottom: bounds.y + bounds.height };
}

/**
 * A drawn box measured from its body's position (world px, the sprite's
 * `x`/`y`): what the player card keeps for the opening and carries with the
 * body (`placeGhostFootprint`). The drawn box itself is the animation
 * frame's, and a walker's frames are not one size (a sprite sheet's Walk is
 * shorter or wider than its Idle, and a frame's empty margin differs), so a
 * card re-anchored on `drawnGhostBox` every frame jumped with each step and
 * each stop: the box's top moved, and the popover flipped above and below
 * it (owner 2026-12-06).
 */
export function ghostFootprint(box: GhostBox, at: { x: number; y: number }): GhostBox {
    return { left: box.left - at.x, top: box.top - at.y, right: box.right - at.x, bottom: box.bottom - at.y };
}

/** `footprint` (`ghostFootprint`) put down at the body's position `at`, in world px. */
export function placeGhostFootprint(footprint: GhostBox, at: { x: number; y: number }): GhostBox {
    return {
        left: footprint.left + at.x,
        top: footprint.top + at.y,
        right: footprint.right + at.x,
        bottom: footprint.bottom + at.y,
    };
}

/**
 * What a click or a tap on a walker hits (a peer's ghost, your own walker):
 * its drawn box less the frame's margins (`BALANCE.clickWalk.walkerHitInset`),
 * so the body is hit and not the empty air round it. The card still anchors
 * on the whole drawn box (`drawnGhostBox`). Null when nothing is drawn.
 */
export function walkerHitBox(sprite: Pick<GhostSprite, 'visible' | 'active' | 'frame' | 'getBounds'>): GhostBox | null {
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
    bodies: Iterable<readonly [string, Pick<GhostSprite, 'depth' | 'visible' | 'active' | 'frame' | 'getBounds'>]>,
): string | null {
    let hit: string | null = null;
    let hitDepth = -Infinity;
    for (const [peerId, sprite] of bodies) {
        // A destroyed body (a peer who left, a ghost rebuilt) is never hit.
        if (sprite.active === false) continue;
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
    /** Phaser's own; read and called only by a layer that culls (`viewRect`). */
    visible?: boolean;
    setVisible?(visible: boolean): unknown;
    setActive?(active: boolean): unknown;
}

/**
 * A floating name label: positioned, re-worded and re-coloured as presence
 * changes (a party tag lands, a peer joins our party), destroyed with its body.
 */
export interface GhostLabel {
    setPosition(x: number, y: number): unknown;
    setText(text: string): unknown;
    setColor(colour: string): unknown;
    /** The Guild emblem before the words (`GhostNameplate`); a room that draws none leaves it out. */
    setEmblem?(emblem: GuildEmblem | null): unknown;
    destroy(): unknown;
    /** Phaser's own (a text hung from its bottom edge); a spec double may leave them out. */
    y?: number;
    displayHeight?: number;
    /** Phaser's own; called only by a layer that culls (`viewRect`). */
    setVisible?(visible: boolean): unknown;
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
    /** The accessories string those came from (re-parsed only on a change). */
    accessoriesWire: string;
    /**
     * That string normalized (`formatAccessoryLook`): a new wire string with
     * the same look (token order, an unclamped nudge) leaves the rig alone.
     */
    accessoriesLook: string;
    /** The peer's reports on the layer's clock, drawn an adaptive delay behind (`GhostTrack`). */
    track: GhostTrack;
    /** The last report pushed, to tell a new one from the same one read again next frame. */
    report: { lastSeen: number; x: number; y: number; mv: number | undefined; dir: Direction8 | undefined };
    /** The layer clock when the label was last re-derived. */
    labelAt: number;
    /** The record the label was last derived from (a session hands the same object until it changes). */
    labelRecord: PeerPresence;
    /**
     * Near enough the camera's view to be drawn (`ghostInView`, #5460 step
     * 2). Always true in a room without `viewRect`. False: hidden and
     * inactive, and `step` only moves it.
     */
    inView: boolean;
    /** Whether the driver had the shadow up when the ghost was culled (it is put back as it was). */
    shadowShown: boolean;
}

/** What a room says about its own ghosts. */
export interface PeerGhostOptions {
    /**
     * Sprite scale for a ghost body. A district draws Pokémon at 1 under a
     * camera zoomed to 3; the club is a painting at zoom 1 and draws them at 3.
     * A walker's pace goes by it too (`HubWorldPlayer.paceScale`), and so
     * does how far a ghost may move between reports before it snaps.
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
    /**
     * The camera's view in world px (Phaser's `worldView`), asked once a
     * frame. With it, a ghost whose feet are off it by more than
     * `BALANCE.townGhostCullMarginPx` (`ghostInView`, the square's rule) is
     * hidden and inactive, body, shadow, label and what it wears: it still
     * follows presence, but is not re-labeled, sorted or animated until it
     * comes back (#5460 step 2, Zosma's crowded districts). Left out, every
     * ghost is drawn: the club, the Stadium and the plot, whose 3D views
     * read the bodies (`drawn`) under a camera that is not this one.
     */
    viewRect?(): GhostViewRect | undefined;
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

/** How far past the view a ghost is still drawn: the square's margins (`ghost-view.ts`). */
const CULL_MARGINS = {
    marginPx: BALANCE.townGhostCullMarginPx,
    hysteresisPx: BALANCE.townGhostCullHysteresisPx,
};

/** Ghost body alpha — present, but clearly not the thing you control. */
const GHOST_ALPHA = 0.85;
const GHOST_SHADOW_ALPHA = 0.4;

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
    /**
     * The layer's own clock: the game time `render` has been given, so the
     * tracks run on the scene's frame rate and a spec steps them with
     * `deltaMs` alone.
     */
    private clock = 0;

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
        /** The body's playing animation key (its Walk or Idle row), or null before its sheet is live. */
        anim: string | null;
        species: string;
        accessories: string[];
        /** The label as drawn — the name, and any party tag (doc 50 §7a.3). */
        label: string;
        /**
         * Drawn (true), or held and moved but culled off the camera's view
         * (`viewRect`, #5460 step 2): the square's field of the same name.
         */
        inView: boolean;
    }[] {
        return [...this.ghosts.entries()].map(([peerId, ghost]) => ({
            peerId,
            x: ghost.sprite.x,
            y: ghost.sprite.y,
            depth: ghost.sprite.depth,
            direction: ghost.direction,
            walking: ghost.walking,
            anim: ghost.sprite.anims?.currentAnim?.key ?? null,
            species: ghost.species,
            accessories: [...ghost.accessories],
            label: ghost.labelView.text,
            inView: ghost.inView,
        }));
    }

    /**
     * Reconcile the bodies on screen against the peers reported HERE.
     *
     * Each body is drawn between two of its peer's reports, a little in the
     * past (`GhostTrack`, the square's interpolation too). It used to ease
     * toward the newest report with a ~58 ms time constant, tuned for a
     * 50 ms send: with reports 100 to 200 ms apart (#2159's pacer, Zosma's
     * tick) it got there long before the next one and stood, then set off
     * again (owner 2026-12-03). A move no sprint explains (a scene change, a
     * visit swap) still snaps.
     *
     * `deltaMs` is the game time since the last call (the scene's `update`
     * delta), which drives the layer's clock; left out, it is one 60 fps
     * frame.
     */
    render(peers: readonly PeerPresence[], deltaMs: number = BALANCE.townGhostFrameMs): void {
        if (Number.isFinite(deltaMs) && deltaMs > 0) this.clock += deltaMs;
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
        }
        // Last frame's view, which the margin more than covers (the square's too).
        const view = this.ghosts.size > 0 ? this.opts.viewRect?.() : undefined;

        for (const peer of peers) {
            let ghost = this.ghosts.get(peer.peerId);
            const identity = peerSpriteIdentity(peer, 'town');
            if (ghost && ghost.identity !== identity) {
                // A leader change needs a new body, not just a position update
                // — and so does a new coat on the same species (a shiny
                // made leader over a normal one).
                this.destroyGhost(peer.peerId, ghost);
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
            this.step(ghost, peer, deltaMs, view);
        }
    }

    /**
     * One body, one frame. A new report (a new `lastSeen`, or a pose that
     * changed under the same one, as a spec's double does) goes onto the
     * track, stamped on the layer's clock: this frame, less how long ago it
     * landed (`lastSeen`, at most one frame back). The body is drawn where
     * the track says it was a delay ago. The accessories are re-parsed only
     * when their string changes, and the label re-derived only for a new
     * record object or every `townGhostLabelRefreshMs` (what it shows that
     * the record does not carry): 30+ ghosts did all of it every frame.
     *
     * With a `view` (`viewRect`), a body off it is still moved, but its
     * label, row and animation wait until it is back (`cull`, `show`).
     */
    private step(ghost: PeerGhost, peer: PeerPresence, deltaMs: number, view: GhostViewRect | undefined): void {
        const accessories = peer.accessories ?? '';
        if (accessories !== ghost.accessoriesWire) {
            ghost.accessoriesWire = accessories;
            const look = parseAccessoryLook(accessories);
            const normalized = formatAccessoryLook(look.ids, look.fit);
            if (normalized !== ghost.accessoriesLook) {
                ghost.accessoriesLook = normalized;
                ghost.accessories = ghost.driver.setAccessories(look.ids, look.fit);
            }
        }
        // By `hd` when the peer sends one, `dir` otherwise (doc 73 §4).
        const facing = peerFacing(peer);
        const report = ghost.report;
        const fresh =
            peer.lastSeen !== report.lastSeen ||
            peer.x !== report.x ||
            peer.y !== report.y ||
            peer.mv !== report.mv ||
            facing !== report.dir;
        if (fresh) {
            ghost.report = { lastSeen: peer.lastSeen, x: peer.x, y: peer.y, mv: peer.mv, dir: facing };
            ghost.track.push({ t: this.stampOf(peer, deltaMs), seenAt: peer.lastSeen, x: peer.x, y: peer.y, dir: facing, mv: peer.mv });
        }
        const at = ghost.track.sample(this.clock);
        ghost.sprite.setPosition(at.x, at.y);
        ghost.shadow.x = at.x;
        ghost.shadow.y = at.y;
        ghost.label.setPosition(at.x, at.y - this.opts.labelDy);
        const dir = at.dir ?? ghost.direction;
        const moving = at.moving;
        // Moved wherever it is: where it stands decides whether it is drawn.
        const inView = !view || ghostInView(at, view, CULL_MARGINS, ghost.inView);
        if (!inView) {
            if (ghost.inView) this.cull(ghost);
            else if (ghost.shadow.visible) {
                // The driver put its shadow up while it was out of view (its
                // sheet went live): kept for when it comes back.
                ghost.shadowShown = true;
                ghost.shadow.setVisible?.(false);
            }
            return;
        }
        if (!ghost.inView) {
            this.show(ghost, peer, moving, dir);
            return;
        }
        if (peer !== ghost.labelRecord || this.clock - ghost.labelAt >= BALANCE.townGhostLabelRefreshMs) {
            ghost.labelAt = this.clock;
            ghost.labelRecord = peer;
            this.relabel(ghost, peer);
        }
        // A teammate who walks past you has to pass BEHIND you and then in
        // front, the same as you do past them (W8).
        this.opts.sort(ghost.sprite, ghost.shadow);

        if (moving && (!ghost.walking || dir !== ghost.direction)) {
            ghost.driver.playWalk(dir);
            ghost.walking = true;
        } else if (!moving && (ghost.walking || dir !== ghost.direction)) {
            ghost.driver.setIdle(dir);
            ghost.walking = false;
        }
        ghost.direction = dir;
    }

    /**
     * A ghost that left the camera's view: hidden (body, shadow, label and
     * what it wears) and its body and shadow set inactive, so Phaser stops
     * stepping their animations. It stays in `ghosts`, held and moved: only
     * drawing stops. Off the map it also drops out of everything that reads
     * a drawn body (`visible` / `active`): the player card's hit test and
     * the walk-up list (`bodyAt`, `standing`).
     */
    private cull(ghost: PeerGhost): void {
        ghost.inView = false;
        // The shadow is the driver's to show (it waits for a live frame), so
        // it is put back as the driver left it, not simply shown.
        ghost.shadowShown = ghost.shadow.visible === true;
        ghost.sprite.setVisible?.(false);
        ghost.sprite.setActive?.(false);
        ghost.shadow.setVisible?.(false);
        ghost.shadow.setActive?.(false);
        ghost.label.setVisible?.(false);
        for (const image of ghost.driver.accessoryImages()) image.setVisible(false);
    }

    /**
     * A culled ghost back in view, drawn this frame as it is now: its current
     * walk or idle in its current facing (never the frame it was hidden on),
     * a label derived from the newest record, and its row. What it wears
     * follows the body in the same frame (the accessory rig reads `visible`
     * on postupdate).
     */
    private show(ghost: PeerGhost, peer: PeerPresence, moving: boolean, dir: Direction8): void {
        ghost.inView = true;
        ghost.sprite.setActive?.(true);
        ghost.sprite.setVisible?.(true);
        ghost.shadow.setActive?.(true);
        ghost.shadow.setVisible?.(ghost.shadowShown);
        ghost.label.setVisible?.(true);
        ghost.labelAt = this.clock;
        ghost.labelRecord = peer;
        this.relabel(ghost, peer);
        this.opts.sort(ghost.sprite, ghost.shadow);
        if (moving) ghost.driver.playWalk(dir);
        else ghost.driver.setIdle(dir);
        ghost.walking = moving;
        ghost.direction = dir;
    }

    /**
     * A report's time on the layer clock: now, less how long ago it landed
     * by the wall clock, never more than this frame back (it was not here
     * last frame) and never ahead.
     */
    private stampOf(peer: PeerPresence, deltaMs: number): number {
        const age = Date.now() - peer.lastSeen;
        const frame = Number.isFinite(deltaMs) && deltaMs > 0 ? deltaMs : 0;
        return this.clock - Math.min(frame, Math.max(0, Number.isFinite(age) ? age : 0));
    }

    private labelView(peer: PeerPresence): GhostLabelView {
        return this.opts.labelFor?.(peer) ?? { text: peer.name, colour: PMD_INFO };
    }

    private relabel(ghost: PeerGhost, peer: PeerPresence): void {
        const view = this.labelView(peer);
        if (view.text !== ghost.labelView.text) ghost.label.setText(view.text);
        if (view.colour !== ghost.labelView.colour) ghost.label.setColor(view.colour);
        if (!sameEmblem(view.emblem, ghost.labelView.emblem)) ghost.label.setEmblem?.(view.emblem ?? null);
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
            // peer's shiny and held-stone forme, never the forme last
            // fought in (`peerSpriteVariant`).
            const manager = await this.loader.loadPokemon(this.scene, spriteInfo.spriteId, species, {
                ...peerSpriteVariant(peer, 'town'),
                animations: this.opts.animations ?? HUB_NPC_ANIMATIONS,
            });
            // The player may have walked out or evolved while the sprite
            // loaded. In the latter case a newer spawn owns the slot, and this
            // load mounts no body.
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
                // Never `manager.destroy()`: the loader shares this manager
                // with every caller of the same species, coat and set here,
                // a station keeper included, and destroying it freed their
                // sheets under them (Sentry PMD-ONLINE-BG). The cache frees
                // it, once everybody who asked has given it back.
                this.loader.giveBack(manager);
                return;
            }
            const driver = new PMDAnimationDriver(this.scene, manager, spriteInfo.spriteId, this.opts.readinessPolicy);
            const sprites = driver.initSprites(latest.x, latest.y);
            driver.ensureAnimations();
            const direction = peerFacing(latest) ?? 'down';
            driver.setIdle(direction);
            // Dressed before it is ever drawn.
            const accessoriesWire = latest.accessories ?? '';
            const look = parseAccessoryLook(accessoriesWire);
            const accessories = driver.setAccessories(look.ids, look.fit);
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
            const ghost: PeerGhost = {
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
                accessoriesWire,
                accessoriesLook: formatAccessoryLook(look.ids, look.fit),
                track: new GhostTrack(
                    { t: this.clock, seenAt: latest.lastSeen, x: latest.x, y: latest.y, dir: peerFacing(latest), mv: latest.mv },
                    BALANCE.ghostInterp,
                    BALANCE.townGhostWarpPx,
                    BALANCE.walkerRunPxPerSecond * (this.opts.scale ?? 1),
                ),
                report: { lastSeen: latest.lastSeen, x: latest.x, y: latest.y, mv: latest.mv, dir: peerFacing(latest) },
                labelAt: this.clock,
                labelRecord: latest,
                // Culled on the first frame it is out of view, like any other.
                inView: true,
                shadowShown: false,
            };
            this.ghosts.set(peerId, ghost);
            // Destroyed by someone else (the scene's display list), it still
            // leaves the map: the hit test and the walk-up never read it.
            // The body is already dying here, so it is not destroyed again
            // (`destroyGhost`'s `bodyDying`).
            onGhostDestroyed(sprites.sprite, () => {
                this.loader.giveBack(manager);
                if (this.ghosts.get(peerId) === ghost) this.destroyGhost(peerId, ghost, true);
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

    /**
     * Retire one body. `bodyDying` is the body's own DESTROY event calling
     * (`onGhostDestroyed`), and then the sprite is left to finish dying.
     * Phaser emits DESTROY after `Sprite.preDestroy` has dropped `anims` and
     * before it clears `scene`, the guard against a second call, so
     * destroying it again from inside the event threw on
     * `this.anims.destroy()`. When the display list did that at a scene's
     * shutdown, the throw broke off the shutdown and the handoff with it:
     * a player who left the Guild Grounds for the Stadium while a peer still
     * stood on the lawn kept the lawn on screen and never reached the floor
     * (zosma-party, nightly run 47459928541).
     */
    private destroyGhost(peerId: string, ghost: PeerGhost, bodyDying = false): void {
        // Off the map first, so the body's own destroy event finds it gone.
        if (this.ghosts.get(peerId) === ghost) this.ghosts.delete(peerId);
        // Before the sprite dies, so a room reading it in `onDespawn` still can.
        this.opts.onDespawn?.(peerId);
        if (!bodyDying) ghost.sprite.destroy();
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
