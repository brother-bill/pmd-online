import * as THREE from 'three';

import type { WalkEffectFrame } from '../../services/walk-frame';
import {
    PARTICLE_FLIPBOOK_FPS,
    ParticleFlipbook,
    type ParticleFlipbookSheet,
    type ParticleFlipbookSpot,
} from '../../../../shared/lib/three/particle-flipbook';
import { HOME_3D_WORLD_PER_PX } from './home-3d-layout';

/**
 * An emote's `Emote_*` particle over the walker or a ghost, in a 3D walk
 * view (gap 5 of the 2026-11-18 parity audit): the sheet 2D plays
 * (`SceneEmoteStage`'s `playParticle`), from an `emote` entry in the frame's
 * effects, through `ParticleFlipbook`. The glyph's bubble is already a chat
 * chip over the body; this is the PMD flourish beside it, so 2D's rule
 * holds in 3D too: the particle is never the only channel.
 *
 * One flipbook a sheet (nine sheets exist, a party rarely plays two at
 * once), so a burst of emotes is one draw a sheet, and none at rest.
 * Played under Reduce Motion, as 2D plays it. The room and the camp share
 * this; each says where a body's feet are in its world (`place`).
 */

/** One sheet's play: its quad's centre in the view's world, and when it starts and is over. */
export interface EmoteParticleSpot extends ParticleFlipbookSpot {
    readonly sheet: string;
    readonly endMs: number;
}

/** How long a one-shot sheet plays, ms: its row at the 2D loader's rate. */
export function emoteParticleMs(sheet: Pick<ParticleFlipbookSheet, 'frames_per_row'>): number {
    return (Math.max(1, Math.floor(sheet.frames_per_row)) * 1000) / PARTICLE_FLIPBOOK_FPS;
}

/**
 * Where an emote's particle plays (THREE-free, for a spec): over the
 * speaker's feet as the view stands them (`feet`, world units), as high as
 * 2D plays it over them (`lift`, sprite px at the views' px-to-world scale,
 * the scale `chatHeadWorld` is in), from its own start for one play.
 */
export function emoteParticleSpot(
    effect: Pick<WalkEffectFrame, 'startedMs' | 'lift'>,
    feet: { readonly x: number; readonly y: number; readonly z: number },
    sheet: ParticleFlipbookSheet,
): EmoteParticleSpot {
    return {
        sheet: sheet.key,
        x: feet.x,
        y: feet.y + (effect.lift ?? 0) * HOME_3D_WORLD_PER_PX,
        z: feet.z,
        startedMs: effect.startedMs,
        endMs: effect.startedMs + emoteParticleMs(sheet),
    };
}

export interface EmoteParticlesOptions {
    /** The flipbooks' mesh names start with it (`home-3d-emote`, `camp-3d-emote`), for a probe. */
    readonly name: string;
    /** The 2D particle manifest's row for a key (`ParticleLoaderService.sheet`), or null. */
    readonly sheet: (key: string) => ParticleFlipbookSheet | null;
    /** The sheet's picture (`particleSheetPath`, through the view's textures). */
    readonly texture: (sheet: ParticleFlipbookSheet) => Promise<THREE.Texture>;
    /** The speaker's feet in the view's world for an effect's frame px; null to play nothing. */
    readonly place: (effect: WalkEffectFrame) => { readonly x: number; readonly y: number; readonly z: number } | null;
}

interface EmoteBook {
    readonly sheet: ParticleFlipbookSheet;
    flipbook: ParticleFlipbook | null;
}

/**
 * The emote particles one view plays. An emote starts on the first frame
 * that lists its id (ids rise across the page) and plays its sheet once
 * from its own `startedMs`, to its last frame even if the frame stops
 * listing it, as 2D's fire-and-forget sprite does. A sheet's picture is
 * fetched the first time an emote needs it; a missing sheet plays nothing.
 */
export class EmoteParticles {
    readonly group = new THREE.Group();
    private lastId = 0;
    private spots: EmoteParticleSpot[] = [];
    private readonly books = new Map<string, EmoteBook>();
    private disposed = false;

    constructor(private readonly options: EmoteParticlesOptions) {
        this.group.name = `${options.name}-particles`;
    }

    /** Start every emote particle this frame lists for the first time. */
    sync(effects: readonly WalkEffectFrame[] | undefined): void {
        if (this.disposed || !effects) return;
        let started = false;
        for (const effect of effects) {
            if (effect.id <= this.lastId) continue;
            this.lastId = Math.max(this.lastId, effect.id);
            if (effect.kind !== 'emote' || !effect.sheet) continue;
            const book = this.book(effect.sheet);
            const feet = book ? this.options.place(effect) : null;
            if (!book || !feet) continue;
            this.spots.push(emoteParticleSpot(effect, feet, book.sheet));
            started = true;
        }
        if (started) this.handOut();
    }

    /** Lay this draw's frames at `nowMs`, tinted by the view's light (white without), a played-out sheet dropped. */
    step(nowMs: number, tint?: THREE.Color): void {
        if (this.disposed) return;
        if (this.spots.length) {
            const left = this.spots.filter(spot => spot.endMs > nowMs);
            if (left.length !== this.spots.length) {
                this.spots = left;
                this.handOut();
            }
        }
        for (const book of this.books.values()) {
            const flipbook = book.flipbook;
            if (!flipbook) continue;
            if (tint) flipbook.setTint(tint);
            flipbook.step(nowMs);
        }
    }

    /** How many particles drew on the last `step`, every sheet: for a spec and the probe. */
    playing(): number {
        let count = 0;
        for (const book of this.books.values()) count += book.flipbook?.playing ?? 0;
        return count;
    }

    /** The flipbooks' meshes: not surfaces, so an AO pass must not see them. */
    meshes(): THREE.Object3D[] {
        return [...this.books.values()].flatMap(book => (book.flipbook ? [book.flipbook.mesh] : []));
    }

    dispose(): void {
        if (this.disposed) return;
        this.disposed = true;
        for (const book of this.books.values()) book.flipbook?.dispose();
        this.books.clear();
        this.spots = [];
        this.group.removeFromParent();
    }

    /** A sheet's book, made and fetched the first time an emote plays it; null while the manifest lacks it. */
    private book(key: string): EmoteBook | null {
        const known = this.books.get(key);
        if (known) return known;
        const sheet = this.options.sheet(key);
        if (!sheet) return null;
        const book: EmoteBook = { sheet, flipbook: null };
        this.books.set(key, book);
        void this.options.texture(sheet).then(
            texture => {
                if (this.disposed) return;
                book.flipbook = new ParticleFlipbook(sheet, texture, {
                    name: `${this.options.name}-${sheet.key}`,
                    worldPerPx: HOME_3D_WORLD_PER_PX,
                    loop: false,
                });
                this.group.add(book.flipbook.mesh);
                this.handOut();
            },
            () => undefined,
        );
        return book;
    }

    /** Hand each flipbook its sheet's spots. */
    private handOut(): void {
        for (const book of this.books.values()) {
            book.flipbook?.setSpots(this.spots.filter(spot => spot.sheet === book.sheet.key));
        }
    }
}
