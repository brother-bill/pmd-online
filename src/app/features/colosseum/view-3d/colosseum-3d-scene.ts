import * as THREE from 'three';

import { BALANCE } from '../../../shared/config/balance.config';
import { SHADOW_WIDTH_PX, shadowSizeOf } from '../../../shared/config/entity-shadow.config';
import { COLOSSEUM_3D } from '../config/colosseum-3d.config';
import { drawnBoxAboutCentre, drawnFrameBoxes, type MeasurableTexture } from '../../multiplayer/lib/chat/bubble-anchor';
import { PMD_DIRECTIONS } from '../../../shared/lib/grid/grid-util';
import { LIVE_RENDERERS } from '../../../shared/lib/graphics/graphics-settings';
import { getPMDSpriteInfo } from '../../../shared/lib/pokemon-data/pmd-species-adapter';
import type { FormationEdit } from '../lib/colosseum-formation';
import { frameRect as sheetFrameRect, PmdSpriteSheets } from '../../../shared/lib/three/pmd-sprite-sheets';
import { cardLight, cardLightOf, cardNormal } from '../../../shared/lib/three/card-lighting';
import type { ThreeQuality } from '../../../shared/lib/three/three-quality.service';
import { layoutBars, type BarBox, type BarRequest, type BarSpot } from '../scenes/colosseum-bar-layout';
import { ARENA_DARK } from '../scenes/colosseum-arena-paint';
import { APRON, STAND_FACING, STAND_FROM, TILE, championFrame, type ArenaLayout } from '../scenes/colosseum-layout';
import { SIDE_COLOURS } from '../scenes/colosseum-presenter';
import {
    CHEER_MIN_AMP,
    CHEER_STAND_ORDER_MS,
    RIPPLE_PX_PER_MS,
    cheerBaseAmp,
    cheerHopMs,
    cheerJitterMs,
    cheerScale,
    crowdSheetKey,
    isCommonSheet,
    type CrowdBody as PlannedBody,
    type CrowdPlan,
} from '../scenes/colosseum-crowd-plan';
import type { Colosseum3dSource } from '../services/colosseum-3d-view.service';
import { buildArena, flamePoints, groundPoint, heightGrid, propPoint, sunVisibility, tierTop, type ArenaMesh, type HeightGrid } from './colosseum-3d-arena';
import { frameRect, placeCamera, settle, standingBox, type CameraGoal, type GroundRect, type ViewRect } from './colosseum-3d-camera';
import { CrowdBatch, DecalBatch, MirrorTextures, SpriteCard, canvasTexture, type CardFrame, type CrowdBody, type CrowdWave } from './colosseum-3d-cards';
import { releaseSharedThreeObjects } from '../../../shared/lib/three/shared-three-objects';
import type { PmdAnimationSheet, PmdSpriteSheet } from '../../../shared/lib/three/pmd-sprite-sheets';
import { ownerOf, readMirror, shadowCenter, type MirrorFrameLike, type MirrorObject } from './colosseum-3d-mirror';
import { Colosseum3dStands } from './colosseum-3d-stands';

/**
 * The Colosseum in 3D (prototype, 2026-10-27): the bowl, its crowd and its
 * light built from the arena layout, and every frame the 2D scene's
 * fighters, VFX, numbers, rings and props stood in it
 * (`colosseum-3d-mirror.ts`). It owns the renderer and its loop; the
 * component owns the DOM, the input and the lifecycle.
 */

const P = BALANCE.colosseumPresenter;

/** The HP bar, in texels (the presenter's numbers). */
const BAR_W = 16;
const BAR_H = 7;
const BAR_GAP = 1;
/** The fighter's feet sit this many px below its sprite's y (where its ring is). */
const FEET_PX = 8;
/** Flame light (candela-ish, three's physical units): a warm pool on the apron, never a blown-out one. */
const BRAZIER_LIGHT = 5;
const TORCH_LIGHT = 3;
const SIN_PITCH = Math.sin(THREE.MathUtils.degToRad(COLOSSEUM_3D.camera.pitchDeg));
const LIGHT = COLOSSEUM_3D.light;
const CONTACT = COLOSSEUM_3D.contact;

/** How often the mirrored sheets are looked over, and how long one may go undrawn, in frames. */
const PRUNE_EVERY_FRAMES = 60;
const UNUSED_FRAMES = 600;

export type Colosseum3dStage = 'loading' | 'ready' | 'placing' | 'watching' | 'settled';

export interface Colosseum3dSceneDeps {
    readonly source: Colosseum3dSource;
    /** The HUD's state, for the camera's room and the bars. */
    readonly stage: () => Colosseum3dStage;
    /** The Champion screen is up: the camera frames the gong (`championFrame`). */
    readonly champion: () => boolean;
    /** The part of the canvas the HUD leaves the picture (fractions, y down). */
    readonly view: () => ViewRect;
    readonly placement: () => FormationEdit | null;
    readonly resolveUrl: (rel: string) => string;
    readonly reducedMotion: () => boolean;
    readonly quality: () => ThreeQuality;
    readonly onContextLost: () => void;
    readonly onFrameError: (error: unknown) => void;
    /** Each frame's numbers, for the probe. */
    readonly onStats?: (stats: Colosseum3dStats) => void;
}

export interface Colosseum3dStats {
    /** CPU ms of the 3D frame (mirror, pose, render submit). */
    cpuP50: number;
    cpuP95: number;
    frames: number;
    draws: number;
    triangles: number;
    fighters: number;
    crowd: number;
    scale: number;
}

interface FighterSeen {
    id: string;
    obj: MirrorObject;
    /** Projected feet, drawing-buffer px, y down. */
    sx: number;
    sy: number;
    alpha: number;
}

export class Colosseum3dScene {
    private readonly renderer: THREE.WebGLRenderer;
    private readonly scene = new THREE.Scene();
    private readonly camera = new THREE.PerspectiveCamera(COLOSSEUM_3D.camera.fovDeg, 16 / 9, COLOSSEUM_3D.camera.near, COLOSSEUM_3D.camera.far);
    private readonly overlay: CanvasRenderingContext2D | null;
    private readonly textures = new MirrorTextures();
    /** The common crowd's sheets, for as long as the view is up. */
    private readonly sheets: PmdSpriteSheets;
    /** The seated plan's guests' (shinies, legends, fans), freed with its bodies. */
    private guestSheets: PmdSpriteSheets | null = null;
    private readonly viewportPx = new THREE.Vector2(1, 1);
    private readonly cards = new Map<object, SpriteCard>();
    private readonly cardRoot = new THREE.Group();
    private readonly rings: DecalBatch;
    private readonly glows: DecalBatch;
    private readonly shadows: DecalBatch;
    private readonly lines: DecalBatch;
    /** The one light: the stone is lit by it in three's Lambert, every card by `cardLight` over the same list. */
    private readonly hemi: THREE.HemisphereLight;
    private readonly sun: THREE.DirectionalLight;
    private readonly lights: THREE.Light[] = [];
    private readonly skyLights: THREE.Light[] = [];
    private readonly toSun = new THREE.Vector3(...LIGHT.sunFrom).normalize();
    private readonly cardLit = cardLightOf();
    private readonly normal = new THREE.Vector3();
    private readonly toCamera = new THREE.Vector3();
    private heights: HeightGrid | null = null;
    private crowdShadowTex: THREE.Texture;
    private crowdContacts: DecalBatch | null = null;
    private readonly flames: { light: THREE.PointLight | null; glow: THREE.Sprite; base: number; phase: number }[] = [];
    private readonly flameRoot = new THREE.Group();
    private readonly glowTexture: THREE.Texture;
    private placementMesh: { edit: FormationEdit; batch: DecalBatch; texture: THREE.Texture } | null = null;
    private arena: ArenaMesh | null = null;
    private arenaKey = '';
    private layout: ArenaLayout | null = null;
    private crowd: CrowdBatch[] = [];
    private crowdBodies = 0;
    private readonly stands = new Colosseum3dStands();
    private readonly waves: (CrowdWave | null)[] = [null, null, null, null];
    private readonly hostBase = new WeakMap<object, number>();
    private readonly propRole = new WeakMap<object, ArenaLayout['props'][number] | null>();
    private readonly tinted = new Map<string, HTMLCanvasElement>();
    private goal: CameraGoal | null = null;
    private readonly target = new THREE.Vector3();
    private distance = 0;
    private scale = 1;
    private zoomInAt = 0;
    private frameNo = 0;
    private readonly cpu: number[] = [];
    private lastTime = 0;
    private clock = 0;
    private disposed = false;
    private readonly onLost: (event: Event) => void;
    private readonly scratch = new THREE.Vector3();
    private readonly scratchColour = new THREE.Color();
    private barSpots = new Map<string, BarSpot>();
    private barKey = '';

    constructor(
        private readonly canvas: HTMLCanvasElement,
        private readonly overlayCanvas: HTMLCanvasElement,
        private readonly deps: Colosseum3dSceneDeps,
    ) {
        this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: false, powerPreference: 'high-performance' });
        this.renderer.outputColorSpace = THREE.SRGBColorSpace;
        // No tone curve (doc 80): the stone and the cards land on their 2D painting.
        this.renderer.toneMapping = THREE.NoToneMapping;
        const shadowed = deps.quality() === 'full';
        // Only the bowl casts, and it never moves: drawn once a pit (`ensureArena`).
        this.renderer.shadowMap.enabled = shadowed;
        this.renderer.shadowMap.autoUpdate = false;
        this.overlay = overlayCanvas.getContext('2d');
        this.onLost = event => {
            event.preventDefault();
            if (this.disposed) return;
            this.renderer.setAnimationLoop(null);
            this.deps.onContextLost();
        };
        canvas.addEventListener('webglcontextlost', this.onLost);
        this.sheets = new PmdSpriteSheets({ resolveUrl: deps.resolveUrl, renderer: this.renderer });

        const dark = new THREE.Color().setRGB(ARENA_DARK[0] / 255, ARENA_DARK[1] / 255, ARENA_DARK[2] / 255, THREE.SRGBColorSpace);
        this.scene.background = dark;
        this.scene.fog = new THREE.Fog(dark, 70, 160);
        // Late afternoon in a bowl (`COLOSSEUM_3D.light`).
        this.hemi = new THREE.HemisphereLight(LIGHT.sky, LIGHT.ground, LIGHT.skyIntensity);
        this.sun = new THREE.DirectionalLight(LIGHT.sun, LIGHT.sunIntensity);
        this.sun.position.copy(this.toSun).multiplyScalar(50);
        if (shadowed) {
            this.sun.castShadow = true;
            this.sun.shadow.mapSize.set(LIGHT.shadowMapSize, LIGHT.shadowMapSize);
            this.sun.shadow.bias = -0.0004;
            this.sun.shadow.normalBias = 0.03;
        }
        this.scene.add(this.hemi, this.sun, this.sun.target);
        this.skyLights.push(this.hemi, this.sun);
        this.scene.add(this.cardRoot, this.flameRoot);

        // The presenter's ring, texel for texel (a 26x12 ellipse in a 30x16
        // frame, a 3-texel rim over a faint fill), sampled nearest so it is
        // as crisp on the ground as it is in 2D.
        const ringTex = canvasTexture(30, 16, ctx => {
            ctx.fillStyle = 'rgba(255,255,255,0.38)';
            ctx.beginPath();
            ctx.ellipse(15, 8, 13, 6, 0, 0, Math.PI * 2);
            ctx.fill();
            ctx.lineWidth = 3;
            ctx.strokeStyle = '#fff';
            ctx.beginPath();
            ctx.ellipse(15, 8, 13, 6, 0, 0, Math.PI * 2);
            ctx.stroke();
        }, true);
        this.glowTexture = canvasTexture(64, 64, ctx => {
            const g = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
            g.addColorStop(0, 'rgba(255,255,255,0.95)');
            g.addColorStop(0.45, 'rgba(255,255,255,0.45)');
            g.addColorStop(1, 'rgba(255,255,255,0)');
            ctx.fillStyle = g;
            ctx.fillRect(0, 0, 64, 64);
        });
        // A contact blob: a dark core where the feet meet the ground, soft past it.
        const shadowTex = canvasTexture(64, 32, ctx => {
            const g = ctx.createRadialGradient(32, 16, 0, 32, 16, 30);
            g.addColorStop(0, 'rgba(0,0,0,1)');
            g.addColorStop(0.35, 'rgba(0,0,0,0.8)');
            g.addColorStop(0.7, 'rgba(0,0,0,0.32)');
            g.addColorStop(1, 'rgba(0,0,0,0)');
            ctx.setTransform(1, 0, 0, 0.5, 0, 8);
            ctx.fillStyle = g;
            ctx.fillRect(0, 0, 64, 64);
        });
        this.crowdShadowTex = shadowTex;
        const lineTex = canvasTexture(4, 4, ctx => {
            ctx.fillStyle = '#fff';
            ctx.fillRect(0, 0, 4, 4);
        }, true);
        this.shadows = new DecalBatch(shadowTex, 160, { renderOrder: 1 });
        this.glows = new DecalBatch(this.glowTexture, 160, { additive: true, renderOrder: 2 });
        this.rings = new DecalBatch(ringTex, 160, { renderOrder: 3 });
        this.lines = new DecalBatch(lineTex, 8, { renderOrder: 1 });
        this.shadows.mesh.name = 'contact-cards';
        for (const b of [this.shadows, this.glows, this.rings, this.lines]) this.scene.add(b.mesh);
        LIVE_RENDERERS.add(this.renderer);
    }

    start(): void {
        this.lastTime = performance.now();
        this.renderer.setAnimationLoop(time => {
            try {
                this.frame(time);
            } catch (error) {
                this.renderer.setAnimationLoop(null);
                this.deps.onFrameError(error);
            }
        });
    }

    /** The canvas changed size (CSS px) or pixel ratio. */
    resize(cssW: number, cssH: number, dpr: number): void {
        const w = Math.max(1, Math.round(cssW * dpr));
        const h = Math.max(1, Math.round(cssH * dpr));
        this.renderer.setPixelRatio(1);
        this.renderer.setSize(w, h, false);
        this.overlayCanvas.width = w;
        this.overlayCanvas.height = h;
        this.viewportPx.set(w, h);
        this.camera.aspect = w / h;
        this.camera.updateProjectionMatrix();
        this.goal = null;
    }

    /** The ground point under a canvas point (CSS px from its top-left), tiles; null off the ground. */
    groundAt(cssX: number, cssY: number, cssW: number, cssH: number): { x: number; z: number } | null {
        const ndc = new THREE.Vector2((cssX / cssW) * 2 - 1, 1 - (cssY / cssH) * 2);
        const ray = new THREE.Raycaster();
        ray.setFromCamera(ndc, this.camera);
        const hit = ray.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 1, 0), 0), new THREE.Vector3());
        return hit ? { x: hit.x, z: hit.z } : null;
    }

    get pitOrigin(): { x: number; y: number } | null {
        return this.layout ? { x: this.layout.pit.x, y: this.layout.pit.y } : null;
    }

    // ─── The frame ─────────────────────────────────────────────────────────

    private frame(time: number): void {
        const started = performance.now();
        const dt = Math.min(0.1, Math.max(0, (time - this.lastTime) / 1000));
        this.lastTime = time;
        if (!this.deps.source.paused?.()) this.clock += dt;
        this.frameNo++;
        const layout = this.deps.source.layout();
        if (!layout) return;
        this.ensureArena(layout);

        const children = (this.deps.source.scene.children?.list ?? []) as unknown as MirrorObject[];
        const mirror = readMirror(children);

        // The fighters' feet first: the camera frames them, and the bars, numbers and marks hang off them.
        this.updateCamera(dt, mirror, time);
        this.updateFlames(dt);
        const view = { viewportPx: this.viewportPx, scale: this.scale };

        // Cards: fighters, hosts, props, VFX.
        const now = this.frameNo;
        const fighters: FighterSeen[] = [];
        for (const s of mirror.sprites) {
            const obj = s.obj;
            const frame = this.cardFrame(obj, now);
            if (!frame) continue;
            let card = this.cards.get(obj);
            if (!card) {
                card = new SpriteCard(s.role === 'particle' ? { blend: true, depthNudge: 1.1, renderOrder: 6 } : { depthNudge: 0.35 });
                // What the look probe hides by (`colosseum-3d-probe.ts`).
                card.mesh.name = s.role;
                card.mesh.userData['id'] = s.id;
                this.cards.set(obj, card);
                this.cardRoot.add(card.mesh);
            }
            card.stamp = now;
            const anchor = this.scratch;
            let originY = obj.displayOriginY ?? 0;
            let liftY = 0;
            if (s.role === 'fighter' || s.role === 'host') {
                // Anchored at the feet (where the ring is), so the card takes the
                // feet's depth; the frame is drawn from the same sprite origin.
                let y = obj.y;
                if (s.role === 'host') {
                    const base = Math.max(this.hostBase.get(obj) ?? -Infinity, obj.y);
                    this.hostBase.set(obj, base);
                    liftY = (base - obj.y) * this.scale;
                    y = base;
                }
                groundPoint(layout, obj.x, y + FEET_PX, anchor);
                originY += FEET_PX / Math.max(0.01, obj.scaleY ?? 1);
            } else if (s.role === 'prop') {
                const prop = this.propFor(obj, layout);
                if (prop) propPoint(layout, prop, anchor);
                else groundPoint(layout, obj.x, obj.y, anchor);
            } else {
                groundPoint(layout, obj.x, obj.y, anchor);
                anchor.y = 0;
            }
            card.pose(
                {
                    anchor,
                    frame,
                    originX: obj.displayOriginX ?? 0,
                    originY,
                    scaleX: Math.abs(obj.scaleX ?? 1),
                    scaleY: Math.abs(obj.scaleY ?? 1),
                    flipX: !!obj.flipX,
                    flipY: !!obj.flipY,
                    rotation: obj.rotation ?? 0,
                    tint: obj.tintTopLeft ?? 0xffffff,
                    opacity: obj.alpha,
                    liftY,
                },
                view,
            );
            if (s.role === 'fighter' && s.id) {
                const p = this.project(anchor);
                fighters.push({ id: s.id, obj, sx: p.x, sy: p.y, alpha: obj.alpha });
            }
        }
        for (const [obj, card] of this.cards) {
            if (card.stamp === now) continue;
            card.dispose();
            this.cards.delete(obj);
        }
        this.lightCards(mirror);

        this.drawDecals(mirror, layout);
        const stands = this.stands.frame(layout.pit, this.deps.source.crowd());
        if (stands.clear) this.clearCrowd();
        if (stands.build) void this.buildCrowd(stands.build);
        this.updateCrowd(view);
        this.updatePlacement(layout);

        this.renderer.render(this.scene, this.camera);
        this.drawOverlay(mirror, fighters);
        if (this.frameNo % PRUNE_EVERY_FRAMES === 0) this.textures.prune(this.frameNo - UNUSED_FRAMES);

        const cost = performance.now() - started;
        this.cpu.push(cost);
        if (this.cpu.length > 2000) this.cpu.shift();
        if (this.deps.onStats && this.frameNo % 30 === 0) this.deps.onStats(this.stats(fighters.length));
    }

    stats(fighters = 0): Colosseum3dStats {
        const sorted = [...this.cpu].sort((a, b) => a - b);
        const at = (q: number) => sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))] ?? 0;
        const info = this.renderer.info.render;
        return {
            cpuP50: at(0.5),
            cpuP95: at(0.95),
            frames: sorted.length,
            draws: info.calls,
            triangles: info.triangles,
            fighters,
            crowd: this.crowdBodies,
            scale: this.scale,
        };
    }

    /** Drawing-buffer px (y down) of a world point. */
    private project(p: THREE.Vector3): { x: number; y: number } {
        const v = this.scratch.copy(p).project(this.camera);
        return { x: (v.x * 0.5 + 0.5) * this.viewportPx.x, y: (0.5 - v.y * 0.5) * this.viewportPx.y };
    }

    /** The atlas frame a game object draws now, as a card frame; null when it has none. */
    private cardFrame(obj: MirrorObject, now: number): CardFrame | null {
        const f = obj.frame as MirrorFrameLike | undefined;
        const image = f?.source?.image as (TexImageSource & object) | undefined;
        if (!f || !image || f.rotated || f.cutWidth <= 0 || f.cutHeight <= 0) return null;
        return {
            texture: this.textures.get(f.source, now),
            imageW: f.source.width,
            imageH: f.source.height,
            cutX: f.cutX,
            cutY: f.cutY,
            cutW: f.cutWidth,
            cutH: f.cutHeight,
            trimX: f.x,
            trimY: f.y,
        };
    }

    private propFor(obj: MirrorObject, layout: ArenaLayout): ArenaLayout['props'][number] | null {
        if (this.propRole.has(obj)) return this.propRole.get(obj)!;
        const key = obj.texture?.key;
        const prop = layout.props.find(p => p.key === key && Math.abs(p.x - obj.x) < 1 && Math.abs(p.y - obj.y) < 1) ?? null;
        this.propRole.set(obj, prop);
        return prop;
    }

    // ─── The arena ─────────────────────────────────────────────────────────

    private ensureArena(layout: ArenaLayout): void {
        const key = `${layout.pit.w}x${layout.pit.h}`;
        if (key === this.arenaKey) return;
        // A new pit's stands are `stands`' (emptied, then the 2D crowd's
        // plan for this pit built as it arrives).
        this.arenaKey = key;
        this.layout = layout;
        this.arena?.dispose();
        this.arena = buildArena(layout);
        this.scene.add(this.arena.group);
        this.heights = heightGrid(layout);
        this.placeSun(layout);
        this.buildFlames(layout);
        this.goal = null;
    }

    /**
     * The sun over this bowl: aimed at its centre, its shadow camera round
     * the whole of it. Only the stone casts and takes the shadow map, and it
     * is drawn once here; a card takes the same shade from `sunVisibility`.
     */
    private placeSun(layout: ArenaLayout): void {
        const centre = new THREE.Vector3(layout.gridW / 2, 0, layout.gridH / 2);
        const reach = Math.hypot(layout.gridW, layout.gridH) / 2 + 1;
        this.sun.target.position.copy(centre);
        this.sun.position.copy(centre).addScaledVector(this.toSun, reach + 10);
        this.sun.target.updateMatrixWorld();
        this.sun.updateMatrixWorld();
        if (!this.sun.castShadow) return;
        const cam = this.sun.shadow.camera;
        cam.left = -reach;
        cam.right = reach;
        cam.top = reach;
        cam.bottom = -reach;
        cam.near = 1;
        cam.far = 2 * reach + 20;
        cam.updateProjectionMatrix();
        this.arena!.group.traverse(object => {
            object.castShadow = true;
            object.receiveShadow = true;
        });
        this.renderer.shadowMap.needsUpdate = true;
    }

    /** How much of the sun a standing card at `at` takes (1 where nothing casts). */
    private sunAt(at: THREE.Vector3, height = 1): number {
        return this.sun.castShadow && this.heights ? sunVisibility(this.heights, at, this.toSun, height) : 1;
    }

    /**
     * Every fighter, host and prop card in the arena's light (`cardLight`):
     * the sky, the sun by how much of it reaches the card, and the flames
     * near it, at the leaned normal every standing card takes. A move's VFX
     * stays white: it is light, not lit.
     */
    private lightCards(mirror: ReturnType<typeof readMirror>): void {
        cardNormal(this.camera, this.normal);
        for (const s of mirror.sprites) {
            const card = this.cards.get(s.obj);
            if (!card) continue;
            if (s.role === 'particle') {
                card.light.setRGB(1, 1, 1);
                continue;
            }
            const at = card.anchor;
            this.toCamera.copy(this.camera.position).sub(at).normalize();
            cardLight(this.lights, at, this.normal, this.toCamera, this.cardLit);
            card.light.copy(this.cardLit.unshadowed).add(this.scratchColour.copy(this.cardLit.shadowed).multiplyScalar(this.sunAt(at)));
        }
    }

    private buildFlames(layout: ArenaLayout): void {
        for (const f of this.flames) {
            f.light?.dispose();
            (f.glow.material as THREE.Material).dispose();
        }
        this.flames.length = 0;
        this.flameRoot.clear();
        this.lights.length = 0;
        this.lights.push(...this.skyLights);
        const points = flamePoints(layout);
        const lights = COLOSSEUM_3D.lights[this.deps.quality()];
        // The braziers first (the pit's corners), then torches nearest the gong.
        const cx = layout.pit.x + layout.pit.w / 2;
        const lit = [...points]
            .sort((a, b) => (a.role === 'brazier' ? 0 : 1) - (b.role === 'brazier' ? 0 : 1) || Math.abs(a.at.x - cx) - Math.abs(b.at.x - cx))
            .slice(0, lights);
        points.forEach((p, i) => {
            const glow = new THREE.Sprite(
                new THREE.SpriteMaterial({
                    map: this.glowTexture,
                    color: p.role === 'lantern' ? 0xffd9a0 : 0xffa040,
                    blending: THREE.AdditiveBlending,
                    transparent: true,
                    depthWrite: false,
                    opacity: 0.55,
                }),
            );
            const base = p.role === 'brazier' ? 2.2 : p.role === 'torch' ? 1.3 : 1.1;
            glow.scale.setScalar(base);
            glow.position.copy(p.at);
            glow.renderOrder = 7;
            this.flameRoot.add(glow);
            let light: THREE.PointLight | null = null;
            if (lit.includes(p)) {
                light = new THREE.PointLight(0xffa456, p.role === 'brazier' ? BRAZIER_LIGHT : TORCH_LIGHT, p.role === 'brazier' ? 7 : 5, 1.8);
                light.position.copy(p.at);
                this.flameRoot.add(light);
                this.lights.push(light);
            }
            this.flames.push({ light, glow, base, phase: i * 1.37 });
        });
    }

    private updateFlames(dt: number): void {
        if (dt <= 0 || this.deps.reducedMotion()) return;
        for (const f of this.flames) {
            const flicker = 0.5 + 0.5 * Math.sin(this.clock * 13 + f.phase) * Math.sin(this.clock * 7.3 + f.phase * 2);
            const m = f.glow.material as THREE.SpriteMaterial;
            m.opacity = 0.42 + 0.26 * flicker;
            f.glow.scale.setScalar(f.base * (0.94 + 0.12 * flicker));
            if (f.light) f.light.intensity = (f.base > 2 ? BRAZIER_LIGHT : TORCH_LIGHT) * (0.88 + 0.24 * flicker);
        }
    }

    // ─── The crowd ─────────────────────────────────────────────────────────

    /**
     * The stands from the 2D crowd's own plan (`crowdCast`): the same seats,
     * species, coats, legends and motion, one batch a sheet. A sheet that
     * fails falls back to the species' normal coat, then to a common one.
     */
    private async buildCrowd(plan: CrowdPlan): Promise<void> {
        const loaded = new Map<string, PmdSpriteSheet>();
        const guests = new PmdSpriteSheets({ resolveUrl: this.deps.resolveUrl, renderer: this.renderer });
        await Promise.all(
            plan.sheets.map(async need => {
                try {
                    const sheet = await (isCommonSheet(need) ? this.sheets : guests).load(getPMDSpriteInfo(need.species).spriteId, ['Idle'], { shiny: need.shiny });
                    if (sheet.animations.has('Idle')) loaded.set(crowdSheetKey(need), sheet);
                } catch {
                    // Left out: its bodies wear a fallback.
                }
            }),
        );
        if (this.disposed || !this.stands.current(plan.key)) {
            guests.dispose();
            return;
        }
        this.clearCrowd();
        this.guestSheets = guests;
        const commons = plan.sheets.filter(n => !n.shiny).map(n => crowdSheetKey(n)).filter(k => loaded.has(k));
        if (commons.length === 0) return;
        const sheetOf = (b: PlannedBody): string => {
            const own = crowdSheetKey(b);
            if (loaded.has(own)) return own;
            const plain = crowdSheetKey({ species: b.species, shiny: false });
            return loaded.has(plain) ? plain : commons[b.pick % commons.length]!;
        };
        const standIndex = { north: 0, south: 1, west: 2, east: 3 } as const;
        const perSheet = new Map<string, CrowdBody[]>();
        const contacts: { anchor: THREE.Vector3; w: number; shade: number }[] = [];
        for (const b of plan.bodies) {
            const k = sheetOf(b);
            const sheet = loaded.get(k)!;
            const anim = sheet.animations.get('Idle')!;
            const row = Math.max(0, PMD_DIRECTIONS.indexOf(STAND_FACING[b.stand]));
            const rect = sheetFrameRect(anim, row, 0);
            if (!rect) continue;
            const shrink = 1 - b.row * P.crowdRowShrink;
            const { w, h } = anim.imageSize;
            const t = b.traits;
            const frames = t.animated ? loopFrames(anim, row) : 1;
            const list = perSheet.get(k) ?? [];
            const anchor = new THREE.Vector3(b.x / TILE, tierTop(b.row), b.y / TILE);
            const tall = (rect.h * shrink) / TILE;
            contacts.push({ anchor, w: (SHADOW_WIDTH_PX[shadowSizeOf(sheet.dexId, sheet.variantId)] * shrink) / TILE, shade: 1 - b.row * P.crowdRowDim });
            list.push({
                anchor,
                quad: [-(rect.w / 2) * shrink, -anim.feetTexels * shrink, rect.w * shrink, rect.h * shrink],
                uv: [rect.x / w, 1 - (rect.y + rect.h) / h, (rect.x + rect.w) / w, 1 - rect.y / h],
                shade: 1 - b.row * P.crowdRowDim,
                motion: [t.amp, t.periodMs / 1000, t.phase, t.temper === 'hop'],
                cheer: [cheerScale(t), cheerJitterMs(t) / 1000, cheerHopMs(t) / 1000],
                anim: [frames, t.frameMs / 1000, rect.w / w],
                stand: standIndex[b.stand],
                sun: this.sunAt(anchor, tall),
            });
            perSheet.set(k, list);
        }
        const o = CHEER_STAND_ORDER_MS;
        const rules = {
            order: [o.north / 1000, o.south / 1000, o.west / 1000, o.east / 1000] as const,
            ripple: 1 / (RIPPLE_PX_PER_MS * 1000),
            minHop: CHEER_MIN_AMP,
        };
        for (const [k, bodies] of perSheet) {
            const batch = new CrowdBatch(loaded.get(k)!.animations.get('Idle')!.texture, bodies, rules, TILE);
            batch.mesh.name = 'crowd';
            this.crowd.push(batch);
            this.crowdBodies += bodies.length;
            this.scene.add(batch.mesh);
        }
        // Each body's blob on its seat: drawn once, and it stays on the seat when the body hops.
        const blobs = new DecalBatch(this.crowdShadowTex, contacts.length, { renderOrder: 1 });
        blobs.mesh.name = 'contact-crowd';
        blobs.begin();
        for (const c of contacts) blobs.add(c.anchor.x, c.anchor.z, c.w, (c.w * 0.5) / SIN_PITCH, 0x000000, CONTACT.crowd * c.shade, c.anchor.y + 0.02);
        blobs.end();
        this.crowdContacts = blobs;
        this.scene.add(blobs.mesh);
    }

    private clearCrowd(): void {
        for (const c of this.crowd) c.dispose();
        this.crowd = [];
        this.crowdBodies = 0;
        this.crowdContacts?.dispose();
        this.crowdContacts = null;
        this.guestSheets?.dispose();
        this.guestSheets = null;
    }

    private updateCrowd(view: { viewportPx: THREE.Vector2; scale: number }): void {
        // Each stand cheers with the 2D one: the crowd reports when its
        // cheer began, from where and how big, and every body works out its
        // own hops from that, as the 2D ones do.
        const still = this.deps.reducedMotion();
        (['north', 'south', 'west', 'east'] as const).forEach((stand, i) => {
            const wave = still ? null : this.deps.source.cheer(stand);
            this.waves[i] = wave ? { start: this.clock - wave.agoMs / 1000, originX: wave.atX ?? -1, height: cheerBaseAmp(wave.share) } : null;
        });
        if (this.crowd.length && this.layout) {
            // The stands' light: the sky and the sun at a seat halfway up the bowl
            // (the flames' pools stay on the apron), each body taking its own share of the sun.
            const { pit } = this.layout;
            const at = this.scratch.set(pit.x + pit.w / 2, tierTop(2), pit.y - STAND_FROM - 2);
            this.toCamera.copy(this.camera.position).sub(at).normalize();
            cardLight(this.skyLights, at, this.normal, this.toCamera, this.cardLit);
        }
        for (const c of this.crowd) {
            c.light(this.cardLit.unshadowed, this.cardLit.shadowed);
            c.update(view, this.clock, still ? 0 : 1, this.waves);
        }
    }

    // ─── Decals ────────────────────────────────────────────────────────────

    private drawDecals(mirror: ReturnType<typeof readMirror>, layout: ArenaLayout): void {
        this.rings.begin();
        this.glows.begin();
        this.shadows.begin();
        this.lines.begin();
        for (const d of mirror.decals) {
            const o = d.obj;
            const tint = o.tintTopLeft ?? 0xffffff;
            // The 2D ring and glow are drawn flat on the screen; laid on the
            // ground they are stretched along z by 1/sin(pitch), so the
            // camera's foreshortening gives back the 2D shape and size.
            if (d.kind === 'ring') {
                this.rings.add(o.x / TILE, o.y / TILE, (o.displayWidth ?? 30) / TILE, (o.displayHeight ?? 16) / TILE / SIN_PITCH, tint, o.alpha);
            } else if (d.kind === 'glow') {
                this.glows.add(o.x / TILE, o.y / TILE, (o.displayWidth ?? 48) / TILE, (o.displayHeight ?? 48) / TILE / SIN_PITCH, tint, o.alpha * 0.9);
            } else {
                const w = (o.displayWidth ?? 4) / TILE;
                const h = (o.displayHeight ?? 64) / TILE;
                this.lines.add(o.x / TILE, o.y / TILE + h / 2, w, h, tint, o.alpha);
            }
        }
        // Each fighter's and host's own 2D shadow, where and as wide as the 2D scene draws it.
        for (const o of mirror.shadows) {
            const w = (o.displayWidth ?? 0) / TILE;
            const at = shadowCenter(o);
            this.shadows.add(at.x / TILE, at.y / TILE, w, (w * 0.5) / SIN_PITCH, 0x000000, CONTACT.fighter * o.alpha);
        }
        for (const p of layout.props) {
            if (p.role === 'flag' || p.role === 'banner') continue;
            const at = propPoint(layout, p, this.scratch);
            const w = p.role === 'brazier' || p.role === 'gong' ? 1.2 : 0.8;
            this.shadows.add(at.x, at.z - 0.08, w, (w * 0.5) / SIN_PITCH, 0x000000, CONTACT.prop, at.y + 0.02);
        }
        this.rings.end();
        this.glows.end();
        this.shadows.end();
        this.lines.end();
    }

    private updatePlacement(layout: ArenaLayout): void {
        const edit = this.deps.placement();
        if (this.placementMesh && this.placementMesh.edit !== edit) {
            this.placementMesh.batch.dispose();
            this.placementMesh.texture.dispose();
            this.placementMesh = null;
        }
        if (!edit || this.placementMesh) return;
        const { area } = edit;
        const cols = area.x1 - area.x0 + 1;
        const rows = area.y1 - area.y0 + 1;
        const px = 24;
        const tint = SIDE_COLOURS[edit.side].ring;
        const css = (rgb: number, a: number) => `rgba(${(rgb >> 16) & 255},${(rgb >> 8) & 255},${rgb & 255},${a})`;
        const texture = canvasTexture(cols * px, rows * px, ctx => {
            ctx.fillStyle = css(tint, 0.22);
            ctx.fillRect(0, 0, cols * px, rows * px);
            ctx.fillStyle = 'rgba(255,255,255,0.35)';
            for (let x = 0; x <= cols; x++) ctx.fillRect(Math.min(cols * px - 1, x * px), 0, 1, rows * px);
            for (let y = 0; y <= rows; y++) ctx.fillRect(0, Math.min(rows * px - 1, y * px), cols * px, 1);
            ctx.strokeStyle = css(tint, 0.95);
            ctx.lineWidth = 3;
            ctx.strokeRect(1.5, 1.5, cols * px - 3, rows * px - 3);
            if (edit.held !== null) {
                const home = edit.tiles[edit.held]!;
                ctx.fillStyle = 'rgba(248,208,48,0.3)';
                ctx.fillRect((home.x - area.x0) * px, (home.y - area.y0) * px, px, px);
            }
        }, true);
        const batch = new DecalBatch(texture, 1, { renderOrder: 1 });
        batch.begin();
        batch.add(layout.pit.x + area.x0 + cols / 2, layout.pit.y + area.y0 + rows / 2, cols, rows, 0xffffff, 1, 0.015);
        batch.end();
        this.scene.add(batch.mesh);
        this.placementMesh = { edit, batch, texture };
    }

    // ─── The camera ────────────────────────────────────────────────────────

    private updateCamera(dt: number, mirror: ReturnType<typeof readMirror>, time: number): void {
        const layout = this.layout!;
        const stage = this.deps.stage();
        const view = this.deps.view();
        const canvasPx = { w: this.viewportPx.x, h: this.viewportPx.y };
        const head = COLOSSEUM_3D.camera.headTiles;
        const { pit } = layout;
        const dpr = this.viewportPx.y / Math.max(1, this.canvas.clientHeight || this.viewportPx.y);
        let goal: CameraGoal;
        if (stage === 'watching') {
            const box = standingBox(mirror.sprites, id => !!this.deps.source.fighter(id)?.alive, FEET_PX);
            const pad = P.actionPadTiles;
            let rect: GroundRect;
            if (box) {
                let x0 = Math.max(pit.x - 1, box.x0 - pad);
                let x1 = Math.min(pit.x + pit.w + 1, box.x1 + pad);
                let z0 = Math.max(pit.y - 1, box.z0 - pad);
                let z1 = Math.min(pit.y + pit.h + 1, box.z1 + pad * 0.6);
                if (x1 - x0 < P.actionMinTiles.w) {
                    const mid = (x0 + x1) / 2;
                    x0 = mid - P.actionMinTiles.w / 2;
                    x1 = mid + P.actionMinTiles.w / 2;
                }
                if (z1 - z0 < P.actionMinTiles.h) {
                    const mid = (z0 + z1) / 2;
                    z0 = mid - P.actionMinTiles.h / 2;
                    z1 = mid + P.actionMinTiles.h / 2;
                }
                rect = { x0, z0, x1, z1, top: head };
            } else {
                rect = { x0: pit.x - APRON, z0: pit.y - APRON, x1: pit.x + pit.w + APRON, z1: pit.y + pit.h + APRON, top: head };
            }
            const base = this.pitGoal(layout, 'watching', view, canvasPx);
            goal = frameRect(rect, view, canvasPx, { maxScale: P.actionMaxZoom * dpr, minScale: base.scale });
        } else if (this.deps.champion()) {
            const f = championFrame(layout);
            goal = frameRect({ x0: f.x, z0: f.y, x1: f.x + f.w, z1: f.y + f.h, top: head }, view, canvasPx, { maxScale: P.actionMaxZoom * dpr });
        } else {
            goal = this.pitGoal(layout, stage === 'placing' ? 'placing' : 'ready', view, canvasPx);
        }
        // Out at once; in only once the wider frame has held a while (the 2D rule).
        if (this.goal && goal.scale > this.goal.scale && time - this.zoomInAt < P.actionZoomHoldMs) {
            goal = { ...goal, scale: this.goal.scale, distance: this.goal.distance };
        } else if (!this.goal || goal.scale !== this.goal.scale) {
            this.zoomInAt = time;
        }
        const first = !this.goal;
        this.goal = goal;
        const k = first || this.deps.reducedMotion() ? 1 : settle(dt);
        if (first) {
            this.target.copy(goal.target);
            this.distance = goal.distance;
        } else {
            this.target.lerp(goal.target, k);
            this.distance += (goal.distance - this.distance) * k;
        }
        placeCamera(this.camera, this.target, this.distance);
        // The sprite scale is the camera's own at its target: exactly the
        // goal's clean step once the camera has settled.
        const exact = (this.viewportPx.y / (2 * this.distance * Math.tan(THREE.MathUtils.degToRad(COLOSSEUM_3D.camera.fovDeg) / 2))) * COLOSSEUM_3D.worldPerTexel;
        this.scale = Math.abs(exact - goal.scale) < 0.02 ? goal.scale : exact;
    }

    private pitGoal(layout: ArenaLayout, stage: 'ready' | 'watching' | 'placing', view: ViewRect, canvasPx: { w: number; h: number }): CameraGoal {
        const margin = stage === 'ready' ? APRON + 1 : APRON;
        const { pit } = layout;
        return frameRect(
            { x0: pit.x - margin, z0: pit.y - margin - (stage === 'ready' ? 0.6 : 0), x1: pit.x + pit.w + margin, z1: pit.y + pit.h + margin, top: COLOSSEUM_3D.camera.headTiles },
            view,
            canvasPx,
        );
    }

    // ─── The overlay: bars, numbers, marks ────────────────────────────────

    private drawOverlay(mirror: ReturnType<typeof readMirror>, fighters: FighterSeen[]): void {
        const ctx = this.overlay;
        if (!ctx) return;
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.clearRect(0, 0, this.viewportPx.x, this.viewportPx.y);
        ctx.imageSmoothingEnabled = false;
        const s = this.scale;
        const byObj = new Map<object, FighterSeen>();
        for (const f of fighters) byObj.set(f.obj, f);

        // Where a 2D point attached to a fighter lands: its feet on screen,
        // plus its 2D offset from the sprite at the sprite scale.
        const attach = (o: { x: number; y: number }) => {
            const owner = ownerOf(o, fighters.map(f => ({ x: f.obj.x, y: f.obj.y, f })));
            if (!owner) return null;
            const f = owner.f;
            return { f, x: f.sx + (o.x - f.obj.x) * s, y: f.sy + (o.y - f.obj.y - FEET_PX) * s };
        };

        // HP bars: above each head, laid out so none crosses another fighter.
        // Exactly the 2D bars: the presenter's shown HP (each hit's landing,
        // `annotateTurn`) and its rule for when a bar is up (hurt only).
        const pilotOwner = mirror.chevron ? attach(mirror.chevron)?.f ?? null : null;
        const drawn = new Map<string, BarSpot>();
        {
            const bodies = new Map<string, BarBox>();
            const requests: BarRequest[] = [];
            const views = new Map<string, { hp: number; maxHp: number; side: 'red' | 'blue' }>();
            for (const f of fighters) {
                const v = this.deps.source.fighter(f.id);
                if (!v || !v.alive || f.alpha < 0.5) continue;
                const body = this.bodyBox(f);
                bodies.set(f.id, body);
                views.set(f.id, v);
                if (!v.bar) continue;
                requests.push({ id: f.id, cx: f.sx, aboveTop: Math.round(body.y0 - BAR_GAP * s - BAR_H * s), body });
            }
            const key = requests.map(r => `${r.id}:${Math.round(r.cx)},${Math.round(r.aboveTop)}`).join('|');
            if (key !== this.barKey) {
                this.barKey = key;
                this.barSpots = layoutBars(requests, bodies, (BAR_W + 4) * s, BAR_H * s);
            }
            for (const r of requests) {
                const spot = this.barSpots.get(r.id);
                const v = views.get(r.id);
                if (!spot || !v) continue;
                drawn.set(r.id, spot);
                const pilot = pilotOwner?.id === r.id;
                const x = Math.round(spot.x);
                const y = Math.round(spot.y);
                const u = Math.max(1, Math.round(s));
                const w = Math.round((BAR_W + 4) * s);
                const h = Math.round(BAR_H * s);
                const share = Math.max(0, Math.min(1, v.hp / Math.max(1, v.maxHp)));
                ctx.fillStyle = hex(pilot ? 0xf8d030 : SIDE_COLOURS[v.side].ring);
                ctx.fillRect(x, y, w, h);
                ctx.fillStyle = 'rgba(0,0,0,0.9)';
                ctx.fillRect(x + u, y + u, w - 2 * u, h - 2 * u);
                ctx.fillStyle = '#2a2a2a';
                ctx.fillRect(x + 2 * u, y + 2 * u, w - 4 * u, h - 4 * u);
                ctx.fillStyle = hex(share > 0.25 ? SIDE_COLOURS[v.side].bar : 0xffd04a);
                ctx.fillRect(x + 2 * u, y + 2 * u, Math.max(u, Math.round((w - 4 * u) * share)), h - 4 * u);
            }
        }

        // The placement cursor: the 2D scene's gold tile frame on its dark
        // keyline, on the ground and over every body (2D draws it at depth 190).
        const edit = this.deps.placement();
        if (edit && this.layout) {
            const { pit } = this.layout;
            const x0 = pit.x + edit.cursor.x;
            const z0 = pit.y + edit.cursor.y;
            const corners = [
                [x0, z0],
                [x0 + 1, z0],
                [x0 + 1, z0 + 1],
                [x0, z0 + 1],
            ].map(([x, z]) => {
                const p = this.project(this.scratch.set(x!, 0.01, z!));
                return { x: p.x, y: p.y };
            });
            const pulse = this.deps.reducedMotion() ? 1 : 0.75 + 0.25 * Math.sin(this.clock * 6.25);
            const path = () => {
                ctx.beginPath();
                corners.forEach((c, i) => (i === 0 ? ctx.moveTo(c.x, c.y) : ctx.lineTo(c.x, c.y)));
                ctx.closePath();
            };
            ctx.lineJoin = 'miter';
            path();
            ctx.lineWidth = Math.max(3, 3 * s);
            ctx.strokeStyle = 'rgba(16,24,40,0.9)';
            ctx.stroke();
            path();
            ctx.lineWidth = Math.max(2, 2 * s);
            ctx.strokeStyle = `rgba(248,208,48,${pulse})`;
            ctx.stroke();
        }

        // The pilot's aim: the tile its order faces, gold on the sand (2D's `drawAim`).
        const aim = this.deps.source.aim();
        if (aim && this.layout) {
            const corners = [
                [aim.x, aim.y],
                [aim.x + 1, aim.y],
                [aim.x + 1, aim.y + 1],
                [aim.x, aim.y + 1],
            ].map(([x, z]) => this.project(this.scratch.set(x!, 0.01, z!))).map(p => ({ x: p.x, y: p.y }));
            ctx.beginPath();
            corners.forEach((c, i) => (i === 0 ? ctx.moveTo(c.x, c.y) : ctx.lineTo(c.x, c.y)));
            ctx.closePath();
            ctx.fillStyle = 'rgba(248,208,48,0.18)';
            ctx.fill();
            ctx.lineJoin = 'miter';
            ctx.lineWidth = Math.max(1, Math.round(s));
            ctx.strokeStyle = '#f8d030';
            ctx.stroke();
        }

        // The hop-in's reticles over the fighters it offers, tinted as in 2D
        // (the one under the HUD's cursor white, larger and pulsing), and
        // their list numbers.
        for (const r of mirror.reticles) {
            const at = attach(r);
            const image = r.frame?.source?.image as CanvasImageSource | undefined;
            if (!at || !image || !r.frame) continue;
            const sprite = this.tintedImage(image, r.frame, r.tintTopLeft ?? 0xffffff);
            const w = (r.displayWidth ?? r.frame.cutWidth) * s;
            const h = (r.displayHeight ?? r.frame.cutHeight) * s;
            ctx.globalAlpha = r.alpha;
            ctx.drawImage(sprite, Math.round(at.x - w / 2), Math.round(at.y - h / 2), Math.round(w), Math.round(h));
            ctx.globalAlpha = 1;
        }
        // The pilot's chevron, over its bar wherever the layout put it.
        if (mirror.chevron && pilotOwner) {
            const c = mirror.chevron;
            const image = c.frame?.source?.image as CanvasImageSource | undefined;
            const spot = drawn.get(pilotOwner.id);
            if (image && c.frame) {
                const sprite = this.tintedImage(image, c.frame, 0xffffff);
                const w = c.frame.cutWidth * s;
                const h = c.frame.cutHeight * s;
                const cx = spot ? spot.x + ((BAR_W + 4) * s) / 2 : pilotOwner.sx;
                const top = spot ? spot.y : this.bodyBox(pilotOwner).y0;
                ctx.drawImage(sprite, Math.round(cx - w / 2), Math.round(top - 2 * s - h), Math.round(w), Math.round(h));
            }
        }

        // Damage numbers (and the marks' list numbers): the presenter's own labels, at their 2D offset from
        // their fighter. A label is a readable world text, rastered for the 2D
        // camera so it never reads under the legibility floor
        // (`addReadableWorldText`): it is drawn at least at that raster's own
        // size, so the floor holds here too, and never blurred up past it.
        const drawLabel = (t: MirrorObject) => {
            const canvas = t.canvas as HTMLCanvasElement | undefined;
            const at = attach(t);
            if (!canvas || !at || canvas.width <= 0) return;
            // The raster is at least as big as the label reads in 2D; never
            // smaller than that, and as big as the 3D scale makes it.
            const dw = (t.displayWidth ?? t.width ?? canvas.width) * s;
            const k = Math.max(dw, canvas.width) / canvas.width;
            const w = canvas.width * k;
            const h = canvas.height * k;
            const ox = w * ((t.displayOriginX ?? 0) / Math.max(1, t.width ?? canvas.width));
            const oy = h * ((t.displayOriginY ?? 0) / Math.max(1, t.height ?? canvas.height));
            ctx.globalAlpha = t.alpha;
            ctx.drawImage(canvas, Math.round(at.x - ox), Math.round(at.y - oy), Math.round(w), Math.round(h));
            ctx.globalAlpha = 1;
        };
        for (const t of mirror.markNumbers) drawLabel(t);
        for (const t of mirror.numbers) drawLabel(t);
    }

    /** A fighter's drawn body on screen (drawing-buffer px, y down), from the pose it plays. */
    private bodyBox(f: FighterSeen): BarBox {
        const o = f.obj;
        const s = this.scale;
        const sx = Math.abs(o.scaleX ?? 1);
        const sy = Math.abs(o.scaleY ?? 1);
        const w = o.frame?.realWidth ?? o.width ?? 24;
        const h = o.frame?.realHeight ?? o.height ?? 24;
        // The frame centre relative to the feet, texels (y down).
        const cx = (w / 2 - (o.displayOriginX ?? w / 2)) * sx;
        const cy = (h / 2 - (o.displayOriginY ?? h / 2)) * sy - FEET_PX;
        const frames = o.anims?.currentAnim?.frames?.map(fr => String(fr.textureFrame));
        const texture = o.texture as MeasurableTexture | undefined;
        const box = drawnBoxAboutCentre(texture, frames) ?? (frames ? null : drawnFrameBoxes(texture)?.get(String(o.frame?.name)) ?? null);
        if (!box) return { x0: f.sx - 0.4 * TILE * s, x1: f.sx + 0.4 * TILE * s, y0: f.sy - 1.2 * TILE * s, y1: f.sy };
        return {
            x0: f.sx + (cx + box.left * sx) * s,
            x1: f.sx + (cx + box.right * sx) * s,
            y0: f.sy + (cy + box.top * sy) * s,
            y1: f.sy + (cy + box.bottom * sy) * s,
        };
    }

    /** A frame of a 2D texture, tinted as Phaser tints (multiply), cached. */
    private tintedImage(image: CanvasImageSource, frame: MirrorFrameLike, tint: number): HTMLCanvasElement {
        const key = `${frame.cutX},${frame.cutY},${frame.cutWidth},${frame.cutHeight}:${tint}:${(image as { src?: string }).src ?? ''}`;
        let hit = this.tinted.get(key);
        if (hit) return hit;
        hit = document.createElement('canvas');
        hit.width = frame.cutWidth;
        hit.height = frame.cutHeight;
        const c = hit.getContext('2d');
        if (c) {
            c.drawImage(image, frame.cutX, frame.cutY, frame.cutWidth, frame.cutHeight, 0, 0, frame.cutWidth, frame.cutHeight);
            if (tint !== 0xffffff) {
                c.globalCompositeOperation = 'multiply';
                c.fillStyle = hex(tint);
                c.fillRect(0, 0, frame.cutWidth, frame.cutHeight);
                c.globalCompositeOperation = 'destination-in';
                c.drawImage(image, frame.cutX, frame.cutY, frame.cutWidth, frame.cutHeight, 0, 0, frame.cutWidth, frame.cutHeight);
            }
        }
        this.tinted.set(key, hit);
        return hit;
    }

    dispose(): void {
        if (this.disposed) return;
        this.disposed = true;
        releaseSharedThreeObjects(this.renderer, this.scene);
        this.renderer.setAnimationLoop(null);
        this.canvas.removeEventListener('webglcontextlost', this.onLost);
        for (const card of this.cards.values()) card.dispose();
        this.cards.clear();
        this.clearCrowd();
        for (const b of [this.rings, this.glows, this.shadows, this.lines]) {
            (b.mesh.material as THREE.ShaderMaterial).uniforms['uMap']?.value?.dispose?.();
            b.dispose();
        }
        if (this.placementMesh) {
            this.placementMesh.batch.dispose();
            this.placementMesh.texture.dispose();
        }
        for (const f of this.flames) {
            f.light?.dispose();
            (f.glow.material as THREE.Material).dispose();
        }
        this.glowTexture.dispose();
        this.arena?.dispose();
        this.textures.dispose();
        this.sheets.dispose();
        this.tinted.clear();
        // The sun's shadow map is a render target of its own (32 MiB with its depth).
        this.sun.dispose();
        LIVE_RENDERERS.delete(this.renderer);
        this.renderer.dispose();
        // `dispose` leaves the context to the garbage collector, and it was
        // still there in the square; iOS Safari also caps how many may live.
        this.renderer.forceContextLoss();
        // Its pixels go now, not when the element is collected.
        this.overlayCanvas.width = this.overlayCanvas.height = 0;
    }
}

function hex(rgb: number): string {
    return `#${rgb.toString(16).padStart(6, '0')}`;
}

/**
 * How many frames of a direction's Idle loop sit side by side, one frame's
 * width apart, from frame 0 (the shader steps along the row); 1 when the
 * sheet is laid out any other way, so a body holds its first frame.
 */
function loopFrames(anim: PmdAnimationSheet, row: number): number {
    const first = sheetFrameRect(anim, row, 0);
    if (!first) return 1;
    let n = 1;
    for (;;) {
        const next = sheetFrameRect(anim, row, n);
        if (!next || next.y !== first.y || next.x !== first.x + n * first.w || next.w !== first.w) break;
        n++;
    }
    return n;
}
