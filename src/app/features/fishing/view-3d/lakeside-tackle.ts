import * as THREE from 'three';
import { BALANCE } from '../../../shared/config/balance.config';
import { FISHING_3D } from '../config/fishing-3d.config';
import {
    TACKLE_AT_REST,
    arcPoint,
    reelInProgress,
    tackleAt,
    tackleOnPhase,
    type LakePhase,
    type TacklePose,
    type TackleState,
    type Vec3,
} from './lake-reel';
import { waveHeight } from '../../../shared/lib/three/water-shaders';

/**
 * The reel on the water (doc 44 §2.1, §2.5): rod, line, bobber, the fish's
 * shadow and wake, splash rings, the bite's "!", and the catch's leap. Plain
 * three.js owned by `LakesideScene`, which feeds it the machine's phase and
 * bite state and asks it to draw once a frame.
 *
 * Nothing here decides anything. Every visual is a function of what the
 * service published and of this file's own clock, so a dropped frame or a
 * reduced-motion player sees a different picture of the SAME cast.
 *
 * After a catch or a miss the line reels in and the bobber comes back to
 * the rod tip (`TacklePose`, lake-reel.ts); the view offers Cast again only
 * once it is stowed, so every cast leaves from the rod.
 *
 * Reduced motion (§3.1): the cast, the reel-in and the leap do not fly (the
 * bobber and the catch appear where they land), the escaping wake fades
 * where it is instead of travelling, and the fake nibbles stop. Splash rings still draw —
 * they are feedback, not motion. The camera is never moved from here.
 */

const R = FISHING_3D.reel;
const LINE_POINTS = 16;

/** What landed, as the tackle draws it: a Pokémon's billboard, an item's icon, or nothing. */
export type LakeCatchArt = { kind: 'billboard'; object: THREE.Object3D; setAnchor(p: THREE.Vector3): void } | { kind: 'none' };

interface Ring {
    mesh: THREE.Mesh;
    bornMs: number;
    scale: number;
}

/** An authored display value, stored as given (doc 44 §5.3). */
const shade = (r: number, g: number, b: number): THREE.Color => new THREE.Color().setRGB(r, g, b);

/** What every angler's tackle is made of, yours and the others' (`LakesidePierTackle`). */
export const TACKLE_COLOURS = {
    rod: shade(0.36, 0.24, 0.14),
    line: shade(0.92, 0.92, 0.88),
    bobberTop: shade(0.86, 0.16, 0.14),
    bobberBottom: shade(0.96, 0.96, 0.94),
    ring: shade(0.92, 0.96, 1),
} as const;

/** A rod one unit long: its base at the hand, +y to the tip. */
export function rodGeometry(): THREE.BufferGeometry {
    return new THREE.CylinderGeometry(0.018, 0.03, 1, 5).translate(0, 0.5, 0);
}

/** A splash ring, one unit in radius. */
export function splashRingGeometry(): THREE.BufferGeometry {
    return new THREE.RingGeometry(0.82, 1, 32);
}

/** The bite's "!", drawn once into a small canvas and sampled crisp; null where there is no 2D canvas. */
export function biteMarkTexture(): THREE.CanvasTexture | null {
    const canvas = typeof document !== 'undefined' ? document.createElement('canvas') : null;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return null;
    canvas.width = canvas.height = 32;
    ctx.font = 'bold 28px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineWidth = 5;
    ctx.strokeStyle = '#1a1a2e';
    ctx.strokeText('!', 16, 17);
    ctx.fillStyle = '#ffffff';
    ctx.fillText('!', 16, 17);
    const texture = new THREE.CanvasTexture(canvas);
    texture.magFilter = THREE.NearestFilter;
    texture.minFilter = THREE.NearestFilter;
    return texture;
}

/** How wide the bite's "!" is drawn, world units. */
export const BITE_MARK_SIZE = 0.42;

export class LakesideTackle {
    readonly group = new THREE.Group();
    private readonly rod: THREE.Mesh;
    private readonly line: THREE.Line;
    private readonly linePositions: Float32Array;
    private readonly bobber: THREE.Group;
    private readonly fish: THREE.Mesh;
    private readonly wake: THREE.Line;
    private readonly emote: THREE.Sprite;
    private readonly rings: Ring[] = [];
    private readonly ringGeometry = splashRingGeometry();
    private readonly ringMaterial: THREE.MeshBasicMaterial;
    private readonly disposables: { dispose(): void }[] = [];

    private phase: LakePhase = 'idle';
    private phaseAtMs = 0;
    private tackle: TackleState = TACKLE_AT_REST;
    /** The line's sag when the reel-in began: slack after a miss. */
    private reelFromSag: number = R.lineSag;
    private reducedMotion: boolean;
    private fishAlpha = 0;
    private emoteUntilMs = 0;
    private catchArt: LakeCatchArt = { kind: 'none' };
    private leapFrom: Vec3 | null = null;
    private leapAtMs = 0;
    /** The cast's bobber has touched the water (its ring is drawn once). */
    private castSplashed = true;
    /** The swell's amplitude as the water draws it (reduced motion calms it). */
    private waveAmp = 1;

    private readonly tip = new THREE.Vector3();
    private readonly bobberAt = new THREE.Vector3();
    private readonly scratch = new THREE.Vector3();
    private readonly up = new THREE.Vector3(0, 1, 0);

    constructor(options: { reducedMotion: boolean }) {
        this.reducedMotion = options.reducedMotion;

        const rod = rodGeometry();
        const rodMaterial = new THREE.MeshLambertMaterial({ color: TACKLE_COLOURS.rod });
        this.rod = new THREE.Mesh(rod, rodMaterial);
        this.own(rod, rodMaterial);

        const lineGeometry = new THREE.BufferGeometry();
        this.linePositions = new Float32Array(LINE_POINTS * 3);
        lineGeometry.setAttribute('position', new THREE.BufferAttribute(this.linePositions, 3));
        const lineMaterial = new THREE.LineBasicMaterial({ color: TACKLE_COLOURS.line });
        this.line = new THREE.Line(lineGeometry, lineMaterial);
        this.line.frustumCulled = false;
        this.own(lineGeometry, lineMaterial);

        // Red over white, split at the waterline: the bobber every PMD
        // fishing scene draws.
        this.bobber = new THREE.Group();
        const half = new THREE.SphereGeometry(0.12, 12, 6, 0, Math.PI * 2, 0, Math.PI / 2);
        const red = new THREE.MeshLambertMaterial({ color: TACKLE_COLOURS.bobberTop });
        const white = new THREE.MeshLambertMaterial({ color: TACKLE_COLOURS.bobberBottom });
        const top = new THREE.Mesh(half, red);
        const bottom = new THREE.Mesh(half, white);
        bottom.rotation.x = Math.PI;
        this.bobber.add(top, bottom);
        this.own(half, red, white);

        // The fish is a dark shape under the surface and a V of foam behind
        // it (doc 44 §2.1): a shape, so direction is never colour-only.
        const fishGeometry = new THREE.CircleGeometry(1, 20);
        fishGeometry.rotateX(-Math.PI / 2);
        const fishMaterial = new THREE.MeshBasicMaterial({
            color: new THREE.Color().setRGB(0.02, 0.05, 0.08),
            transparent: true,
            opacity: 0,
            depthWrite: false,
        });
        this.fish = new THREE.Mesh(fishGeometry, fishMaterial);
        this.fish.scale.set(R.fishRadius * 0.6, 1, R.fishRadius);
        this.own(fishGeometry, fishMaterial);

        const wakeGeometry = new THREE.BufferGeometry();
        wakeGeometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(9), 3));
        const wakeMaterial = new THREE.LineBasicMaterial({
            color: new THREE.Color().setRGB(0.92, 0.96, 1),
            transparent: true,
            opacity: 0,
        });
        this.wake = new THREE.Line(wakeGeometry, wakeMaterial);
        this.wake.frustumCulled = false;
        this.own(wakeGeometry, wakeMaterial);

        this.ringMaterial = new THREE.MeshBasicMaterial({
            color: TACKLE_COLOURS.ring,
            transparent: true,
            opacity: 0,
            depthWrite: false,
            side: THREE.DoubleSide,
        });
        this.own(this.ringGeometry, this.ringMaterial);

        this.emote = new THREE.Sprite(new THREE.SpriteMaterial({ map: biteMarkTexture(), depthTest: false, transparent: true }));
        this.emote.scale.set(BITE_MARK_SIZE, BITE_MARK_SIZE, 1);
        this.emote.visible = false;

        this.group.add(this.rod, this.line, this.bobber, this.fish, this.wake, this.emote);
    }

    setReducedMotion(on: boolean): void {
        this.reducedMotion = on;
    }

    /** Where the line and bobber are: on the rod, on the water, or coming back. */
    get pose(): TacklePose {
        return this.tackle.pose;
    }

    /** The machine moved to `phase` (an edge, not every frame). */
    setPhase(phase: LakePhase, nowMs: number): void {
        if (phase === this.phase) return;
        const was = this.phase;
        this.phase = phase;
        this.phaseAtMs = nowMs;
        this.tackle = tackleOnPhase(this.tackle, phase, nowMs, this.reducedMotion);
        this.reelFromSag = phase === 'missed' ? R.slackSag : R.lineSag;
        if (phase !== 'landed') this.clearCatch();
        if (phase === 'bite') {
            this.emoteUntilMs = nowMs + R.emoteMs;
            this.ring(this.restPoint(nowMs), nowMs, 0.6);
            this.fishAlpha = 1;
        }
        // The cast flies from the wait's first frame (the machine's clock
        // started then), and splashes down in update().
        if (phase === 'wait') this.castSplashed = false;
        if (phase === 'landed') {
            const from = was === 'bite' || was === 'reel' ? this.fishPoint(nowMs) : this.restPoint(nowMs);
            this.ring(from, nowMs, 1);
            this.leapFrom = { x: from.x, y: from.y, z: from.z };
            this.fishAlpha = 0;
        } else if (phase === 'missed') {
            this.fishAlpha = 0;
        }
    }

    /**
     * What landed is ready to be drawn (its sheet loaded after the landing
     * edge). It leaps from where the fish was, starting now — or, under
     * reduced motion, is simply on the jetty.
     */
    showCatch(art: LakeCatchArt, nowMs: number): void {
        this.clearCatch();
        this.catchArt = art;
        if (art.kind === 'none') return;
        this.leapAtMs = nowMs;
        this.group.add(art.object);
        this.placeCatch(nowMs);
    }

    /**
     * Draw this frame. `hand` is where the rod is held (the leader's `Offsets`
     * hand, or a point beside the sprite when the frame marks none).
     */
    update(nowMs: number, hand: THREE.Vector3, waveAmp: number): void {
        this.waveAmp = waveAmp;
        const time = nowMs / 1000;

        // ── rod: fixed at the hand; fishing has no pull-direction mechanic ──
        this.tip.set(hand.x + R.rodVector[0], hand.y + R.rodVector[1], hand.z + R.rodVector[2]);
        this.scratch.subVectors(this.tip, hand);
        const length = this.scratch.length();
        this.rod.position.copy(hand);
        this.rod.scale.set(1, length, 1);
        this.rod.quaternion.setFromUnitVectors(this.up, this.scratch.normalize());

        // ── a shadow and wake under the bobber while the fish is on: bite and reel ──
        const fishShown = this.fishAlpha > 0 && (this.phase === 'bite' || this.phase === 'reel');
        this.fish.visible = this.wake.visible = fishShown;
        if (fishShown) this.drawFish(nowMs, waveAmp);

        // ── bobber: where it is for the phase, or on its way back to the rod ──
        this.tackle = tackleAt(this.tackle, nowMs, this.reducedMotion);
        const bobber = this.bobberPoint(nowMs, time, waveAmp);
        if (!this.castSplashed && (this.reducedMotion || nowMs - this.phaseAtMs >= R.castMs || this.phase !== 'wait')) {
            this.castSplashed = true;
            this.ring(this.restPoint(nowMs), nowMs, 0.7);
        }
        this.bobber.position.set(bobber.x, bobber.y, bobber.z);

        // ── line: tip → bobber, taking up its slack as it reels in ──
        this.drawLine(this.tip, bobber, this.lineSag(nowMs));

        // ── "!" over the leader on the bite ──
        this.emote.visible = nowMs < this.emoteUntilMs;
        if (this.emote.visible) this.emote.position.set(hand.x - 0.1, FISHING_3D.leaderAnchor[1] + R.emoteRise, hand.z);

        this.drawRings(nowMs, time, waveAmp);
        if (this.catchArt.kind !== 'none') this.placeCatch(nowMs);
    }

    /** The top of the "!" over the leader, world height, or null while it is down. */
    get markTop(): number | null {
        return this.emote.visible ? this.emote.position.y + BITE_MARK_SIZE / 2 : null;
    }

    dispose(): void {
        this.clearCatch();
        for (const ring of this.rings) ring.mesh.removeFromParent();
        this.rings.length = 0;
        for (const d of this.disposables) d.dispose();
        const emote = this.emote.material;
        emote.map?.dispose();
        emote.dispose();
        this.group.removeFromParent();
    }

    // ─── internals ───

    private own(...things: { dispose(): void }[]): void {
        this.disposables.push(...things);
    }

    /** The bobber's float point on the water right now. */
    private restPoint(nowMs: number): THREE.Vector3 {
        const [x, z] = R.bobberRest;
        return this.bobberAt.set(x, waveHeight(x, z, nowMs / 1000, this.waveAmp), z);
    }

    private fishPoint(nowMs: number): THREE.Vector3 {
        const [x, z] = R.bobberRest;
        return this.bobberAt.set(x, waveHeight(x, z, nowMs / 1000, this.waveAmp) - R.fishDepth, z);
    }

    private bobberPoint(nowMs: number, time: number, waveAmp: number): Vec3 {
        const [x, z] = R.bobberRest;
        const surface = waveHeight(x, z, time, waveAmp);
        const since = nowMs - this.phaseAtMs;
        // Hanging from the rod tip: waiting to be cast, or reeled back in.
        const hanging = { x: this.tip.x, y: this.tip.y - R.bobberHang, z: this.tip.z };
        if (this.tackle.pose === 'stowed') return hanging;
        if (this.tackle.pose === 'reeling') {
            // Eased out: quick off the water, settling under the tip.
            const k = 1 - (1 - reelInProgress(this.tackle, nowMs)) ** 3;
            return arcPoint({ x, y: surface, z }, hanging, k, R.reelArcHeight);
        }
        switch (this.phase) {
            case 'wait': {
                if (this.reducedMotion) return { x, y: surface, z };
                // The cast's flight out from the rod tip.
                if (since < R.castMs) {
                    return arcPoint(
                        { x: this.tip.x, y: this.tip.y, z: this.tip.z },
                        { x, y: surface, z },
                        since / R.castMs,
                        R.castArcHeight,
                    );
                }
                // Cosmetic nibbles, off the clock, never the gameplay RNG.
                const cycle = (nowMs % R.nibblePeriodMs) / R.nibblePeriodMs;
                const dip = cycle > 0.8 ? Math.sin(((cycle - 0.8) / 0.2) * Math.PI) * R.nibbleDepth : 0;
                return { x, y: surface - dip, z };
            }
            case 'bite':
            case 'reel':
                return { x, y: surface - R.biteDepth, z };
            default:
                return { x, y: surface, z };
        }
    }

    /** The line's sag this frame: the phase's, taken up as the reel-in runs. */
    private lineSag(nowMs: number): number {
        if (this.tackle.pose === 'reeling') {
            return this.reelFromSag * (1 - reelInProgress(this.tackle, nowMs));
        }
        return this.phase === 'missed' && this.tackle.pose === 'out' ? R.slackSag : R.lineSag;
    }

    private drawFish(nowMs: number, waveAmp: number): void {
        const at = this.fishPoint(nowMs);
        this.fish.position.copy(at);
        const heading = { x: 0, z: -1 };
        this.fish.rotation.y = Math.atan2(heading.x, heading.z);
        (this.fish.material as THREE.MeshBasicMaterial).opacity = 0.55 * this.fishAlpha;
        // A V of foam opening behind the fish.
        const surface = waveHeight(at.x, at.z, nowMs / 1000, waveAmp) + 0.02;
        const back = 0.9;
        const spread = 0.45;
        const px = -heading.z;
        const pz = heading.x;
        const nose = { x: at.x + heading.x * R.fishRadius, z: at.z + heading.z * R.fishRadius };
        const tailX = at.x - heading.x * back;
        const tailZ = at.z - heading.z * back;
        const pos = this.wake.geometry.getAttribute('position') as THREE.BufferAttribute;
        pos.setXYZ(0, tailX + px * spread, surface, tailZ + pz * spread);
        pos.setXYZ(1, nose.x, surface, nose.z);
        pos.setXYZ(2, tailX - px * spread, surface, tailZ - pz * spread);
        pos.needsUpdate = true;
        (this.wake.material as THREE.LineBasicMaterial).opacity = 0.8 * this.fishAlpha;
    }

    private drawLine(from: THREE.Vector3, to: Vec3, sag: number): void {
        const p = this.linePositions;
        for (let i = 0; i < LINE_POINTS; i++) {
            const t = i / (LINE_POINTS - 1);
            p[i * 3] = from.x + (to.x - from.x) * t;
            p[i * 3 + 1] = from.y + (to.y - from.y) * t - 4 * sag * t * (1 - t);
            p[i * 3 + 2] = from.z + (to.z - from.z) * t;
        }
        (this.line.geometry.getAttribute('position') as THREE.BufferAttribute).needsUpdate = true;
    }

    private ring(at: THREE.Vector3, nowMs: number, scale: number): void {
        const mesh = new THREE.Mesh(this.ringGeometry, this.ringMaterial.clone());
        this.own(mesh.material as THREE.Material);
        mesh.rotation.x = -Math.PI / 2;
        mesh.position.set(at.x, 0, at.z);
        this.group.add(mesh);
        this.rings.push({ mesh, bornMs: nowMs, scale });
    }

    private drawRings(nowMs: number, time: number, waveAmp: number): void {
        for (let i = this.rings.length - 1; i >= 0; i--) {
            const ring = this.rings[i];
            const k = (nowMs - ring.bornMs) / R.ringMs;
            const material = ring.mesh.material as THREE.MeshBasicMaterial;
            if (k >= 1) {
                ring.mesh.removeFromParent();
                material.dispose();
                this.disposables.splice(this.disposables.indexOf(material), 1);
                this.rings.splice(i, 1);
                continue;
            }
            const r = R.ringRadius * ring.scale * (0.25 + 0.75 * k);
            ring.mesh.scale.set(r, r, r);
            ring.mesh.position.y = waveHeight(ring.mesh.position.x, ring.mesh.position.z, time, waveAmp) + 0.03;
            material.opacity = 0.75 * (1 - k);
        }
    }

    /** The catch's place this frame: on the arc, or on the deck once down. */
    private placeCatch(nowMs: number): void {
        const art = this.catchArt;
        if (art.kind === 'none') return;
        const [lx, ly, lz] = R.catchLanding;
        const landing = { x: lx, y: ly, z: lz };
        const k = this.reducedMotion || !this.leapFrom ? 1 : (nowMs - this.leapAtMs) / BALANCE.fish3dLeapMs;
        const at = k >= 1 ? landing : arcPoint(this.leapFrom!, landing, k, R.leapArcHeight);
        art.setAnchor(this.scratch.set(at.x, at.y, at.z));
        if (k >= 1 && this.leapFrom) {
            // A smaller ring where it touches down on the jetty's edge.
            this.leapFrom = null;
            this.ring(this.scratch.set(lx, 0, lz - 0.6), nowMs, 0.45);
        }
    }

    private clearCatch(): void {
        if (this.catchArt.kind !== 'none') this.catchArt.object.removeFromParent();
        this.catchArt = { kind: 'none' };
        this.leapFrom = null;
    }
}
