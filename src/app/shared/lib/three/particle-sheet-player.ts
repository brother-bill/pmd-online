import * as THREE from 'three';

import { ParticleFlipbook, type ParticleFlipbookOptions, type ParticleFlipbookSheet, type ParticleFlipbookSpot } from './particle-flipbook';

/**
 * A view's 2D particle sheets, played as flipbooks: ONE `ParticleFlipbook` a
 * sheet, however many spots play it, so every spot of a sheet is one draw
 * and a sheet with none draws nothing. The camp's watering (`Camp3dWater`),
 * an emote's particle (`EmoteParticles`) and a watered bed's sparkle
 * (`Camp3dGardenMarks`) each hold one, and say only which spots play.
 *
 * A sheet is asked of the manifest the first time a caller names it
 * (`sheet`), and its picture fetched then; while the manifest lacks it the
 * caller gets null and may ask again later. A missing sheet or a picture
 * that never comes plays nothing and raises nothing.
 *
 * A spot with an `endMs` is dropped once the frame clock passes it (a
 * one-shot's last frame); one without plays until the caller's next `set`.
 */

export interface ParticleSheetPlayerOptions {
    /** The player's group's name, for a probe. */
    readonly name: string;
    /** The 2D particle manifest's row for a short key (`ParticleLoaderService.sheet`), or null. */
    readonly sheet: (shortKey: string) => ParticleFlipbookSheet | null;
    /** The sheet's picture (`particleSheetPath`, through the view's textures). */
    readonly texture: (sheet: ParticleFlipbookSheet) => Promise<THREE.Texture>;
    /** Each flipbook's mesh name, from the id the caller gave its sheet. */
    readonly meshName: (id: string, sheet: ParticleFlipbookSheet) => string;
    /** World units per sheet px. */
    readonly worldPerPx: number;
    /** Loop each spot (until the next `set`), or play it once. Default once. */
    readonly loop?: boolean;
    readonly opacity?: number;
    readonly fps?: number;
    /** Multiplies the sheets' colors (`ParticleFlipbookOptions.brightness`). */
    readonly brightness?: number;
    /** Each spot's own frame and opacity over time (`ParticleFlipbookOptions.envelope`). */
    readonly envelope?: ParticleFlipbookOptions['envelope'];
}

/** One spot of a sheet: which (the id it was asked under), where, from when, and until when (none: until the next `set`). */
export interface ParticleSheetSpot extends ParticleFlipbookSpot {
    readonly sheet: string;
    readonly endMs?: number;
}

interface Book {
    readonly sheet: ParticleFlipbookSheet;
    flipbook: ParticleFlipbook | null;
}

export class ParticleSheetPlayer {
    readonly group = new THREE.Group();
    private spots: ParticleSheetSpot[] = [];
    private readonly books = new Map<string, Book>();
    private disposed = false;

    constructor(private readonly options: ParticleSheetPlayerOptions) {
        this.group.name = options.name;
    }

    /**
     * The sheet asked for under `id` (its short key `shortKey`, the id
     * unless told), fetched the first time the manifest has it; null while
     * it does not.
     */
    sheet(id: string, shortKey = id): ParticleFlipbookSheet | null {
        const known = this.books.get(id);
        if (known || this.disposed) return known?.sheet ?? null;
        const sheet = this.options.sheet(shortKey);
        if (!sheet) return null;
        const book: Book = { sheet, flipbook: null };
        this.books.set(id, book);
        void this.options.texture(sheet).then(
            texture => {
                if (this.disposed) return;
                const { worldPerPx, loop = false, opacity, fps, brightness, envelope } = this.options;
                book.flipbook = new ParticleFlipbook(sheet, texture, {
                    name: this.options.meshName(id, sheet), worldPerPx, loop, opacity, fps, brightness, envelope,
                });
                this.group.add(book.flipbook.mesh);
                this.handOut();
            },
            () => undefined,
        );
        return sheet;
    }

    /** Play these spots beside the ones playing. */
    add(spots: readonly ParticleSheetSpot[]): void {
        if (!spots.length) return;
        this.spots.push(...spots);
        this.handOut();
    }

    /** Play exactly these spots. */
    set(spots: readonly ParticleSheetSpot[]): void {
        this.spots = [...spots];
        this.handOut();
    }

    /** Lay this draw's frames at `nowMs`, tinted (white without), a played-out spot dropped. */
    step(nowMs: number, tint?: THREE.ColorRepresentation): void {
        if (this.disposed) return;
        const left = this.spots.filter(spot => spot.endMs === undefined || spot.endMs > nowMs);
        if (left.length !== this.spots.length) {
            this.spots = left;
            this.handOut();
        }
        for (const { flipbook } of this.books.values()) {
            if (!flipbook) continue;
            if (tint !== undefined) flipbook.setTint(tint);
            flipbook.step(nowMs);
        }
    }

    /** How many spots drew on the last `step`: of the sheet asked under `id`, or of every sheet. */
    playing(id?: string): number {
        let count = 0;
        for (const [key, book] of this.books) if (id === undefined || key === id) count += book.flipbook?.playing ?? 0;
        return count;
    }

    /** The share of the opacity each spot drew with on the last `step`, every sheet's in turn: for a spec and the probe. */
    drawnAlphas(): number[] {
        return [...this.books.values()].flatMap(book => book.flipbook?.drawnAlphas() ?? []);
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

    /** Hand each flipbook its sheet's spots. */
    private handOut(): void {
        for (const [id, book] of this.books) book.flipbook?.setSpots(this.spots.filter(spot => spot.sheet === id));
    }
}
