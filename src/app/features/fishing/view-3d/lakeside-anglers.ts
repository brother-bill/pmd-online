import * as THREE from 'three';

import { BALANCE } from '../../../shared/config/balance.config';
import { HOME_3D } from '../../../shared/config/home-3d.config';
import { FISHING_ANIMATIONS, FISHING_CATCH_ANIMATIONS } from '../../../shared/config/sprite-animation-sets';
import { getPMDSpriteInfo } from '../../../shared/lib/pokemon-data';
import type { EmoteDriverLike } from '../../multiplayer/lib/chat/emote-stage';
import { peerSpriteVariant, spriteVariantFor, spriteVariantKey } from '../../../shared/lib/sprites/sprite-variant';
import { PmdActorBillboards, type PmdBillboardActor } from '../../../shared/lib/three/pmd-actor-billboards';
import { PMD_BILLBOARD_DEPTH_NUDGE, PmdBillboard, type BillboardView } from '../../../shared/lib/three/pmd-billboard';
import type { PmdAnimationSheet, PmdSpriteSheet, PmdSpriteSheetsOptions } from '../../../shared/lib/three/pmd-sprite-sheets';
import { waveHeight } from '../../../shared/lib/three/water-shaders';
import { FISHING_3D as F } from '../config/fishing-3d.config';
import type { PierAngler, PierCatch } from '../lib/pier/pier-anglers';
import { isPlaceDrawn, PIER_PLACES, type PierPlace } from '../lib/pier/pier-places';
import { anglerBobber, anglerCasting, anglerFirstSeen, anglerLineAt, anglerOnPhase, anglerSag, pierBobberRest, pierFeet, type AnglerLine } from './lake-pier';
import { arcPoint, type Vec3 } from './lake-reel';
import { LakeSheetPool, type SheetLease } from './lake-sheet-pool';
import { lakeBillboardLook } from './lakeside-billboard';
import type { LakeFootprint } from './lakeside-contacts';
import { lakeEmoteDriver, showLakeEmote, type LakeEmote } from './lakeside-emote';
import { LakesidePierTackle } from './lakeside-pier-tackle';
import { BITE_MARK_SIZE } from './lakeside-tackle';

/**
 * Everybody else who is fishing (doc 108 §4, §8): each angler
 * `PierService` places, as their own Pokémon on their place, with their
 * line in the water, their bite, and the Pokémon they landed held up.
 *
 * Nothing here decides anything: who stands where, what they hold and for
 * how long is `PierService`'s, and this draws the list it is handed.
 *
 * - **Loading** is the price of an angler, not drawing one. Nothing loads
 *   until `open()` (your own Pokémon and the lake first), then the nearest
 *   first and `FISHING_3D.pier.loadsAtOnce` at a time, catches ahead of
 *   anglers since they are only up for seconds. An angler whose picture is
 *   not in yet is not drawn at all, their tackle included.
 * - **What is drawn** is by place, the nearest `setDrawn` of them (the video
 *   preset's). The rest are followed, so one who comes into the count is in
 *   the phase they are in.
 * - **Off screen** a sprite is neither animated nor drawn.
 * - **An emote** plays on whoever sent it (`emoteDriver`), until its time is
 *   up or their line does something.
 */

const R = F.reel;
const P = F.pier;

/** Towards the water, as you stand. */
const TO_WATER = { x: 0, z: -1 } as const;
/** Where the rod is held when the frame marks no hand: beside the body, as yours is. */
const HAND_FALLBACK = new THREE.Vector3(0.18, 0.5, 0);
/** A held catch sorts this much nearer the lens than the angler under it, so a giant never hides it. */
const HELD_IN_FRONT = 0.1;

/** What an angler holds up, from the water to their hands. */
interface Held {
    readonly caught: PierCatch;
    readonly lease: SheetLease;
    billboard: PmdBillboard | null;
    /** The top of its head over its feet, world units at its full size. */
    head: number;
    /** When it left the water, or null for one that is simply there. */
    leapAtMs: number | null;
}

/** One angler as this screen follows them, drawn or not. */
interface Stand {
    angler: PierAngler;
    readonly id: string;
    place: PierPlace | null;
    line: AnglerLine;
    /** Their cast is in the air: its ring is still to be drawn. */
    splashDue: boolean;
    held: Held | null;
    /** The catch a load was last tried for, so one that failed is not asked for again. */
    tried: PierCatch | null;
    /** The top of their head over their feet, world units; 0 until their sheet is in. */
    head: number;
    /** Their hand, off their feet, as last drawn. */
    readonly hand: THREE.Vector3;
    readonly facing: { x: number; z: number };
    emote: LakeEmote | null;
}

interface Actor extends PmdBillboardActor {
    readonly stand: Stand;
}

/** A sheet an angler was let have: what it is of, and the way to give it back. */
interface Admitted {
    readonly actor: Actor;
    readonly key: string;
    lease: SheetLease | null;
    /** What its emotes play, kept as long as the sheet is. */
    readonly emotes: Map<string, SheetLease>;
}

export interface LakesideAnglersOptions extends PmdSpriteSheetsOptions {
    readonly reducedMotion: boolean;
    /** How many places are drawn, nearest first. */
    readonly drawn: number;
}

/** For the probe and the specs. */
export interface LakesideAnglersCounts {
    readonly listed: number;
    readonly drawn: number;
    readonly held: number;
    readonly loading: number;
}

export class LakesideAnglers {
    readonly group = new THREE.Group();
    private readonly pool: LakeSheetPool;
    private readonly tackle = new LakesidePierTackle(PIER_PLACES.length);
    private readonly stands = new Map<number, Stand>();
    private readonly admitted = new Map<string, Admitted>();
    private readonly retryAt = new Map<string, number>();
    /** No retry delay of its own: which angler may load, and when, is `pump`'s. */
    private readonly actors = new PmdActorBillboards<Actor>(billboard => this.group.add(billboard.mesh), 0);
    private loading = 0;
    private opened = false;
    private disposed = false;
    /** Something changed that could let a load start or take an angler out. */
    private stale = false;
    private nextRetry = Infinity;
    private drawn: number;
    private reducedMotion: boolean;
    private stoodVersion = 0;
    /** The last time this was handed: when a failed load may be tried again is counted from it. */
    private nowMs = 0;

    private readonly frustum = new THREE.Frustum();
    private readonly projection = new THREE.Matrix4();
    private readonly body = new THREE.Sphere();
    private readonly anchor = new THREE.Vector3();
    private readonly scratch = new THREE.Vector3();

    constructor(options: LakesideAnglersOptions) {
        this.pool = new LakeSheetPool(options);
        this.drawn = options.drawn;
        this.reducedMotion = options.reducedMotion;
        this.group.name = 'lake-anglers';
        this.group.add(this.tackle.group);
    }

    /** Your own Pokémon and the lake are in: the others may load. */
    open(): void {
        this.opened = true;
        this.stale = true;
    }

    setReducedMotion(on: boolean): void {
        this.reducedMotion = on;
    }

    /** Draw the nearest `count` places; those past it are freed, and those now in it load. */
    setDrawn(count: number): void {
        if (count === this.drawn) return;
        this.drawn = count;
        this.stale = true;
    }

    /** `PierService.anglers()`, whenever it changes. */
    set(anglers: readonly PierAngler[], nowMs: number): void {
        if (this.disposed) return;
        const here = new Set<number>();
        for (const angler of anglers) {
            here.add(angler.arrival);
            const stand = this.stands.get(angler.arrival);
            if (!stand) this.stands.set(angler.arrival, newStand(angler));
            else if (stand.angler !== angler) this.follow(stand, angler, nowMs);
        }
        for (const [arrival, stand] of this.stands) {
            if (here.has(arrival)) continue;
            this.putAway(stand);
            this.stands.delete(arrival);
        }
        this.stale = true;
    }

    /** One frame: `view` is what every sprite at the lake is drawn against. */
    update(nowMs: number, view: BillboardView, waveAmp: number): void {
        if (this.disposed) return;
        this.nowMs = nowMs;
        if (this.stale || nowMs >= this.nextRetry) this.pump(nowMs);
        const { camera } = view;
        camera.updateMatrixWorld();
        this.frustum.setFromProjectionMatrix(this.projection.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
        this.tackle.begin();
        this.actors.each((actor, billboard) => this.draw(actor.stand, billboard, nowMs, view, waveAmp));
        this.tackle.end(nowMs, waveAmp);
    }

    /** Changes whenever `footprints` would answer differently. */
    get version(): number {
        return this.stoodVersion;
    }

    /** Where each angler drawn stands, for the lake's contact shadows (`lakeContactBlobs`). */
    footprints(): LakeFootprint[] {
        const out: LakeFootprint[] = [];
        this.actors.each(({ stand }, billboard) => {
            const w = billboard.shadowWidth();
            if (!stand.place || !w) return;
            const feet = pierFeet(stand.place);
            out.push({ ...feet, w, d: w * F.contact.leader.depthShare, yaw: 0, onDeck: stand.place.on === 'arm', actor: true });
        });
        return out;
    }

    /** Every angler drawn: where their feet are, and how far their body reaches to a side. */
    eachBody(visit: (feet: Readonly<Vec3>, halfWidth: number) => void): void {
        this.actors.each(({ stand }, billboard) => {
            if (!stand.place || !billboard.mesh.visible) return;
            const { left, right } = billboard.drawnHalfWidths();
            visit(pierFeet(stand.place), Math.max(left, right));
        });
    }

    /** Every angler in the picture, and the top of their head, or of what is over it (the "!", a catch), as `camera` sees it. */
    eachHead(camera: THREE.Camera, visit: (id: string, top: THREE.Vector3) => void): void {
        const up = this.scratch.setFromMatrixColumn(camera.matrixWorld, 1);
        this.actors.each(({ stand }, billboard) => {
            if (!stand.place || !billboard.mesh.visible) return;
            const feet = pierFeet(stand.place);
            const top = this.anchor.set(feet.x, feet.y, feet.z);
            const overhead = Math.min(stand.head, P.overheadMax);
            const caught = stand.held?.billboard;
            // A sprite stands along the picture, not along the world's height: its own size goes up the lens.
            if (stand.held && caught) {
                top.y += overhead;
                top.addScaledVector(up, (stand.held.head * (caught.worldPerTexel || F.worldPerTexel)) / F.worldPerTexel);
            } else if (stand.line.phase === 'bite') {
                top.y += overhead + P.markOverHead;
                top.addScaledVector(up, BITE_MARK_SIZE / 2);
            } else {
                top.addScaledVector(up, stand.head);
            }
            visit(stand.id, top);
        });
    }

    /** The body `id` (an arrival) is drawn with, for their emotes; null while there is none. */
    emoteDriver(id: string): EmoteDriverLike | null {
        const find = () => {
            const mine = this.admitted.get(id);
            const billboard = this.actors.billboards().find(entry => entry.id === id)?.billboard;
            if (!mine || !billboard) return null;
            return {
                billboard,
                load: (role: string) => this.loadRole(mine.actor, role),
                set: (emote: LakeEmote | null) => void (mine.actor.stand.emote = emote),
            };
        };
        return find() && lakeEmoteDriver(find);
    }

    counts(): LakesideAnglersCounts {
        const held = [...this.stands.values()].filter(stand => stand.held?.billboard).length;
        return { listed: this.stands.size, drawn: this.actors.billboards().length, held, loading: this.loading };
    }

    dispose(): void {
        if (this.disposed) return;
        this.disposed = true;
        for (const stand of this.stands.values()) this.putAway(stand);
        this.stands.clear();
        this.actors.dispose();
        this.admitted.clear();
        this.pool.dispose();
        this.tackle.dispose();
        this.group.removeFromParent();
    }

    // ─── following ───

    private follow(stand: Stand, angler: PierAngler, nowMs: number): void {
        const line = anglerOnPhase(stand.line, angler.phase, nowMs, this.reducedMotion);
        stand.angler = angler;
        if (angler.place !== stand.place) {
            stand.place = angler.place;
            this.stoodVersion++;
        }
        if (stand.held && stand.held.caught !== angler.held) this.putAway(stand);
        if (line === stand.line) return;
        stand.line = line;
        stand.emote = null;
        stand.splashDue = line.phase === 'line-out';
        // Their water moves only while they are drawn: no ring from a bobber nobody sees.
        if (!stand.place || !stand.head) return;
        if (line.phase === 'bite') this.tackle.ring(pierBobberRest(stand.place), 0.6, nowMs);
        else if (line.phase === 'landed') this.tackle.ring(pierBobberRest(stand.place), 1, nowMs);
    }

    /** Take down what `stand` holds, or stop waiting for it. */
    private putAway(stand: Stand): void {
        stand.held?.billboard?.dispose();
        stand.held?.lease.release();
        stand.held = null;
    }

    // ─── loading ───

    /**
     * Let the nearest load, `loadsAtOnce` at a time. The billboards'
     * registry starts whatever it is handed at once, so it is handed only
     * those already let in and the next few.
     */
    private pump(nowMs: number): void {
        this.stale = false;
        this.nextRetry = Infinity;
        const shown = [...this.stands.values()]
            .filter(stand => isPlaceDrawn(stand.place, this.drawn))
            .sort((a, b) => a.place!.index - b.place!.index);

        for (const stand of shown) this.pumpCatch(stand);

        const actors: Actor[] = [];
        let free = this.opened ? P.loadsAtOnce - this.loading : 0;
        for (const stand of shown) {
            const actor = actorOf(stand);
            const key = `${actor.species}${spriteVariantKey(actor.variant)}`;
            const had = this.admitted.get(stand.id);
            if (had?.key === key) {
                actors.push(had.actor);
                continue;
            }
            const retry = this.retryAt.get(stand.id) ?? -Infinity;
            if (free > 0 && nowMs >= retry) {
                free--;
                if (had) giveBack(had);
                this.admitted.set(stand.id, { actor, key, lease: null, emotes: new Map() });
                actors.push(actor);
                continue;
            }
            if (retry > nowMs) this.nextRetry = Math.min(this.nextRetry, retry);
            // A new coat waits its turn in the old one.
            if (had) actors.push(had.actor);
        }
        this.actors.sync(actors, this.mount, nowMs);

        const kept = new Set(actors.map(actor => actor.id));
        for (const [id, mine] of this.admitted) {
            if (kept.has(id)) continue;
            giveBack(mine);
            this.admitted.delete(id);
            this.stoodVersion++;
        }
        for (const id of this.retryAt.keys()) if (!shown.some(stand => stand.id === id)) this.retryAt.delete(id);
        for (const stand of this.stands.values()) {
            if (kept.has(stand.id)) continue;
            stand.head = 0;
            stand.emote = null;
            this.putAway(stand);
            stand.tried = null;
        }
    }

    private readonly mount = async (actor: Actor): Promise<PmdBillboard> => {
        const { stand, id } = actor;
        const mine = this.admitted.get(id)!;
        try {
            mine.lease = this.pool.take(getPMDSpriteInfo(actor.species).spriteId, FISHING_ANIMATIONS, actor.variant);
            const sheet = await this.load(mine.lease);
            const billboard = new PmdBillboard(sheet, { facing: stand.facing, animation: 'Idle' });
            lakeBillboardLook(billboard.mesh);
            if (this.admitted.get(id) === mine) {
                stand.head = headOf(sheet);
                this.retryAt.delete(id);
            }
            return billboard;
        } catch (error) {
            // Gone while it loaded is no failure; anything else is asked for again later.
            if (!this.disposed && this.admitted.get(id) === mine) {
                giveBack(mine);
                this.admitted.delete(id);
                this.retryAt.set(id, this.nowMs + HOME_3D.actorRetryMs);
            }
            throw error;
        }
    };

    /** One animation an emote plays, in the coat they wear now: freed with their sheet. */
    private readonly loadRole = async (actor: Actor, role: string): Promise<PmdAnimationSheet | undefined> => {
        const mine = this.admitted.get(actor.id);
        if (!mine || this.disposed) return undefined;
        let lease = mine.emotes.get(role);
        if (!lease) {
            lease = this.pool.take(getPMDSpriteInfo(mine.actor.species).spriteId, [role], mine.actor.variant);
            mine.emotes.set(role, lease);
        }
        try {
            return (await lease.sheet).animations.get(role);
        } catch {
            if (mine.emotes.get(role) === lease) mine.emotes.delete(role);
            lease.release();
            return undefined;
        }
    };

    /** Ask for what `stand` holds, once their own picture is in and there is room to load it. */
    private pumpCatch(stand: Stand): void {
        const caught = stand.angler.held;
        if (!caught || !stand.head || stand.held || stand.tried === caught || this.loading >= P.loadsAtOnce) return;
        stand.tried = caught;
        const { spriteId, hasSprite } = getPMDSpriteInfo(caught.species);
        // No picture of it: the labels name it, and nothing stands in for it here.
        if (!hasSprite) return;
        const { form } = spriteVariantFor({ species: caught.species });
        const lease = this.pool.take(spriteId, FISHING_CATCH_ANIMATIONS, { shiny: caught.shiny, ...(form ? { form } : {}) });
        const held: Held = { caught, lease, billboard: null, head: 0, leapAtMs: null };
        stand.held = held;
        void this.load(lease).then(
            sheet => {
                if (this.disposed || stand.held !== held) return;
                const billboard = new PmdBillboard(sheet, { facing: stand.facing, animation: 'Idle' });
                lakeBillboardLook(billboard.mesh);
                billboard.sortNearer(PMD_BILLBOARD_DEPTH_NUDGE + HELD_IN_FRONT);
                billboard.mesh.visible = false;
                this.group.add(billboard.mesh);
                held.billboard = billboard;
                held.head = headOf(sheet);
            },
            () => {
                if (stand.held === held) this.putAway(stand);
            },
        );
    }

    /** One of the loads at once, until it has answered: a picture nobody wants any more still holds the line. */
    private async load(lease: SheetLease): Promise<PmdSpriteSheet> {
        this.loading++;
        try {
            return await lease.sheet;
        } finally {
            this.loading--;
            this.stale = true;
        }
    }

    // ─── drawing ───

    private draw(stand: Stand, billboard: PmdBillboard, nowMs: number, view: BillboardView, waveAmp: number): void {
        const { place } = stand;
        if (!place) return;
        const reduced = this.reducedMotion;
        stand.line = anglerLineAt(stand.line, nowMs, reduced);
        const { line } = stand;
        const feet = pierFeet(place);
        const casting = anglerCasting(line, nowMs, reduced);

        // Towards the water; towards you with a catch to show.
        const showing = stand.angler.held !== null;
        stand.facing.x = showing ? view.camera.position.x - feet.x : TO_WATER.x;
        stand.facing.z = showing ? view.camera.position.z - feet.z : TO_WATER.z;
        const role = casting ? 'Throw' : 'Idle';
        const { emote } = stand;
        if (emote && !casting) showLakeEmote(emote, billboard, nowMs, () => this.actors.playRole(stand.id, billboard, emote.role, nowMs, this.loadRole));
        else if (billboard.role !== role) billboard.play(role, nowMs);
        billboard.setAnchor(this.anchor.set(feet.x, feet.y, feet.z));
        const shown = this.onScreen(feet, stand, billboard);
        billboard.mesh.visible = shown;
        const firstDraw = !billboard.worldPerTexel;
        if (shown || firstDraw) billboard.update(nowMs, view);
        if (firstDraw) this.stoodVersion++;

        if (shown) {
            const hand = billboard.handWorld(view.camera, this.scratch);
            if (hand) stand.hand.set(hand.x - feet.x, hand.y - feet.y, hand.z - feet.z);
            else stand.hand.copy(HAND_FALLBACK);
        }
        const hand = { x: feet.x + stand.hand.x, y: feet.y + stand.hand.y, z: feet.z + stand.hand.z };
        const tip = { x: hand.x + R.rodVector[0], y: hand.y + R.rodVector[1], z: hand.z + R.rodVector[2] };
        const rest = pierBobberRest(place);
        const surface = waveHeight(rest[0], rest[1], nowMs / 1000, waveAmp);
        if (stand.splashDue && !casting) {
            stand.splashDue = false;
            if (line.phase === 'line-out') this.tackle.ring(rest, 0.7, nowMs);
        }
        const mark = line.phase === 'bite' ? { x: feet.x, y: feet.y + Math.min(stand.head, P.overheadMax) + P.markOverHead, z: feet.z } : null;
        this.tackle.push(
            {
                hand,
                tip,
                bobber: anglerBobber(line, tip, rest, surface, nowMs, reduced),
                sag: anglerSag(line, tip, rest, nowMs),
                mark,
            },
            view.camera.quaternion,
        );
        this.drawHeld(stand, feet, { x: rest[0], y: surface, z: rest[1] }, shown, nowMs, view);
    }

    /** The catch: out of the water and up over their head, or, under reduced motion, simply there. */
    private drawHeld(stand: Stand, feet: Readonly<Vec3>, water: Vec3, shown: boolean, nowMs: number, view: BillboardView): void {
        const { held } = stand;
        const billboard = held?.billboard;
        if (!held || !billboard) return;
        if (!billboard.worldPerTexel && !this.reducedMotion) held.leapAtMs = nowMs;
        const overhead = { x: feet.x, y: feet.y + Math.min(stand.head, P.overheadMax), z: feet.z };
        const k = held.leapAtMs === null || this.reducedMotion ? 1 : (nowMs - held.leapAtMs) / BALANCE.fish3dLeapMs;
        const at = k >= 1 ? overhead : arcPoint(water, overhead, k, R.leapArcHeight / 2);
        billboard.setAnchor(this.anchor.set(at.x, at.y, at.z));
        const role = k >= 1 ? 'Idle' : 'Hop';
        if (billboard.role !== role) billboard.play(role, nowMs);
        billboard.mesh.visible = shown || k < 1;
        if (billboard.mesh.visible || !billboard.worldPerTexel) billboard.update(nowMs, { ...view, maxWidth: P.catchMaxWidth });
    }

    /** Is any of `stand`'s body, or what they hold up, in the picture? */
    private onScreen(feet: Readonly<Vec3>, stand: Stand, billboard: PmdBillboard): boolean {
        const { left, right } = billboard.halfWidthTexels;
        const half = Math.max(left, right) * F.worldPerTexel;
        const tall = stand.head + (stand.angler.held ? P.catchMaxWidth : P.markOverHead);
        this.body.center.set(feet.x, feet.y + tall / 2, feet.z);
        this.body.radius = Math.hypot(half, tall / 2);
        return this.frustum.intersectsSphere(this.body);
    }
}

function newStand(angler: PierAngler): Stand {
    return {
        angler,
        id: String(angler.arrival),
        place: angler.place,
        line: anglerFirstSeen(angler.phase),
        splashDue: false,
        held: null,
        tried: null,
        head: 0,
        hand: HAND_FALLBACK.clone(),
        facing: { ...TO_WATER },
        emote: null,
    };
}

function giveBack({ lease, emotes }: Admitted): void {
    lease?.release();
    for (const emote of emotes.values()) emote.release();
}

/** An angler as the town draws them: their own coat, form and look. */
function actorOf(stand: Stand): Actor {
    const { peer } = stand.angler;
    return { id: stand.id, species: peer.species, variant: peerSpriteVariant(peer, 'town'), stand };
}

/** The top of the head over the feet, world units, read off the standing frame. */
export function headOf(sheet: PmdSpriteSheet): number {
    const idle = sheet.animations.get('Idle');
    return idle ? Math.max(1, idle.frameSize.h - idle.feetTexels - P.headroomTexels) * F.worldPerTexel : 0;
}
