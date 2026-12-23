import { DestroyRef, Injectable, computed, effect, inject, signal, untracked, type Signal } from '@angular/core';
import type { AccessoryFit } from '@singularity/pmd-contracts';
import { FIGURE_SNAPSHOT } from '../../../../core/services/figure-snapshot/figure-snapshot';
import { BALANCE } from '../../../config/balance.config';
import { PMD_DIRECTIONS } from '../../../lib/grid/grid-util';
import { figureUnion, type FigureBox, type FigurePicture } from '../../../lib/pokemon-sprite/figure-snapshot';
import { PortraitLoaderService } from '../../../lib/portraits/portrait-loader.service';
import { loadSpeciesArt, type PortraitSubject, type SpeciesArtStatus } from '../../../lib/portraits/species-portrait';
import type { SpriteVariant } from '../../../lib/sprites/sprite-variant';
import type { Direction8 } from '../../../types/grid';

/** Whom to draw: read off the roster entry, never `WardrobeData.species` (a nickname). */
export interface WardrobeFigure {
    readonly species: string;
    readonly variant: SpriteVariant;
    readonly portrait: PortraitSubject;
}

/** Every facing, front first, then around the body (owner, 2026-12-23: all 8, never 5). */
export const WARDROBE_FACINGS: readonly Direction8[] = PMD_DIRECTIONS;

/** One facing's picture. */
export interface WardrobeShot {
    /** The game's picture; null until drawn, or when it could not be. */
    readonly picture: FigurePicture | null;
    /** Asked for and not drawn, while other facings were: a surface says so in words. */
    readonly missing: boolean;
}

type Shots = Readonly<Record<Direction8, WardrobeShot>>;

/** The draft look the pictures show. */
interface Look {
    readonly figure: WardrobeFigure;
    readonly ids: readonly string[];
    readonly fit: AccessoryFit;
}

/** Body pixels kept clear around the figure, so a small nudge outward does not change the scale. */
const VIEW_MARGIN_PX = 3;

const NO_SHOTS = Object.fromEntries(WARDROBE_FACINGS.map(facing => [facing, { picture: null, missing: false }])) as Record<Direction8, WardrobeShot>;

function contains(outer: FigureBox, inner: FigureBox): boolean {
    return inner.x >= outer.x && inner.y >= outer.y &&
        inner.x + inner.width <= outer.x + outer.width && inner.y + inner.height <= outer.y + outer.height;
}

/** The square around `box`, `margin` clear on its longer sides. */
function squareAround(box: FigureBox, margin: number): FigureBox {
    const side = Math.max(box.width, box.height) + 2 * margin;
    return {
        x: Math.floor(box.x + (box.width - side) / 2),
        y: Math.floor(box.y + (box.height - side) / 2),
        width: side,
        height: side,
    };
}

/**
 * The wardrobe's pictures of the Pokémon in the DRAFT look (what it wears and
 * each nudge, unsaved), one per facing, drawn by the running game through
 * `FIGURE_SNAPSHOT`. Provided by the dialog, so the Pieces tab's strip and
 * the Adjust tab show the same set.
 *
 * All eight are drawn once a change settles
 * (`BALANCE.wardrobePreviewDebounceMs`), so a run of presses asks for one set.
 * The facing being adjusted (`lead`) is also drawn at once, one picture at a
 * time and always the newest look, so a dragged piece follows the finger.
 * The old picture stays up until its newer one is in, and an older one that
 * comes back late is dropped.
 *
 * `box` is the part of the body's space every picture shows: one square for
 * all of them, so a body pixel is the same size everywhere and stays put
 * while a piece moves. It only grows for a look's pieces, and never while a
 * piece is held (`hold`).
 *
 * When the game draws nothing at all (no scene, a headless renderer, a
 * species with no sprites) `fallback` is true and the portrait stands in,
 * with its art note.
 */
@Injectable()
export class WardrobePictures {
    private readonly snapshot = inject(FIGURE_SNAPSHOT);
    private readonly portraits = inject(PortraitLoaderService);

    private readonly shotsState = signal<Shots>(NO_SHOTS);
    private readonly boxState = signal<FigureBox | null>(null);
    private readonly fallbackState = signal(false);
    private readonly portraitState = signal<{ url: string | null; status: SpeciesArtStatus | null }>({ url: null, status: null });

    readonly shots = this.shotsState.asReadonly();
    readonly box = this.boxState.asReadonly();
    /** Every facing came back empty: the portrait stands in. */
    readonly fallback = this.fallbackState.asReadonly();
    readonly portraitUrl = computed(() => this.portraitState().url);
    readonly artStatus = computed(() => this.portraitState().status);
    /** The facing drawn at once on a change: the one the player is looking at. */
    readonly lead = signal<Direction8>('down');

    private look: Look | null = null;
    private timer: ReturnType<typeof setTimeout> | undefined;
    /** The newest change's number, and each facing's newest picture's. */
    private serial = 0;
    private readonly shown = new Map<Direction8, number>();
    private leadBusy = false;
    private held = false;
    private destroyed = false;
    /** What the box was fitted for: other pieces start it over. */
    private boxIds: readonly string[] | null = null;
    /** The figure whose portrait was looked up already. */
    private portraitFor: WardrobeFigure | null = null;

    constructor() {
        inject(DestroyRef).onDestroy(() => {
            clearTimeout(this.timer);
            this.destroyed = true;
        });
    }

    /** Draw this look, and redraw on every change of it. Call once, from an injection context. */
    follow(figure: Signal<WardrobeFigure | null>, ids: Signal<readonly string[]>, fit: Signal<AccessoryFit>): void {
        effect(() => {
            const who = figure();
            const look = who && { figure: who, ids: ids(), fit: fit() };
            untracked(() => this.change(look));
        });
    }

    /** A piece is being dragged: keep the scale still until it is let go. */
    hold(held: boolean): void {
        this.held = held;
        if (!held) this.fitBox();
    }

    private change(look: Look | null): void {
        clearTimeout(this.timer);
        this.look = look;
        this.serial++;
        if (!look) return;
        this.timer = setTimeout(() => void this.drawAll(), BALANCE.wardrobePreviewDebounceMs);
        // Before the first set there is nothing on screen to keep up with.
        if (this.boxState()) void this.drawLead();
    }

    private ask(look: Look, facing: Direction8): Promise<FigurePicture | null> {
        const { figure, ids, fit } = look;
        return this.snapshot({ species: figure.species, variant: figure.variant, accessories: ids, fit, facing }).catch(() => null);
    }

    /** The facing in view, again for as long as the look changed while it was being drawn. */
    private async drawLead(): Promise<void> {
        if (this.leadBusy) return;
        this.leadBusy = true;
        try {
            let drawn = -1;
            while (this.look && drawn !== this.serial && !this.destroyed) {
                const facing = this.lead();
                drawn = this.serial;
                const picture = await this.ask(this.look, facing);
                if (picture) this.show(drawn, { [facing]: picture });
            }
        } finally {
            this.leadBusy = false;
        }
    }

    private async drawAll(): Promise<void> {
        const look = this.look;
        const serial = this.serial;
        if (!look) return;
        const pictures = await Promise.all(WARDROBE_FACINGS.map(facing => this.ask(look, facing)));
        if (serial !== this.serial || this.destroyed) return;
        const none = pictures.every(picture => !picture);
        this.fallbackState.set(none);
        if (none) {
            this.shotsState.set(NO_SHOTS);
            await this.loadPortrait(look.figure);
            return;
        }
        this.show(serial, Object.fromEntries(WARDROBE_FACINGS.map((facing, i) => [facing, pictures[i]])));
        if (this.boxIds !== look.ids) {
            this.boxIds = look.ids;
            if (!this.held) this.boxState.set(null);
        }
        this.fitBox();
    }

    /** Put pictures up, except where a newer look's is up already. A null is a facing the game did not draw. */
    private show(serial: number, pictures: Partial<Record<Direction8, FigurePicture | null>>): void {
        if (this.destroyed) return;
        const next = { ...this.shotsState() };
        for (const [facing, picture] of Object.entries(pictures) as [Direction8, FigurePicture | null][]) {
            if ((this.shown.get(facing) ?? -1) > serial) continue;
            this.shown.set(facing, serial);
            next[facing] = { picture, missing: !picture };
        }
        this.shotsState.set(next);
        if (this.boxState()) this.fitBox();
    }

    private fitBox(): void {
        if (this.held) return;
        const inks = Object.values(this.shotsState()).flatMap(shot => shot.picture ? [shot.picture.ink] : []);
        if (inks.length === 0) return;
        const now = this.boxState();
        const need = figureUnion(inks);
        if (now && contains(now, need)) return;
        this.boxState.set(squareAround(now ? figureUnion([now, need]) : need, VIEW_MARGIN_PX));
    }

    private async loadPortrait(figure: WardrobeFigure): Promise<void> {
        if (this.portraitFor === figure) return;
        this.portraitFor = figure;
        const { url, status } = await loadSpeciesArt(this.portraits, figure.portrait);
        if (this.portraitFor === figure && !this.destroyed) this.portraitState.set({ url, status });
    }
}
