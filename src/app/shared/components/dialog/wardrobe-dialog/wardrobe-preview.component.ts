import { ChangeDetectionStrategy, Component, DestroyRef, effect, inject, input, signal, untracked } from '@angular/core';
import { TranslationService } from '@singularity/ngx-utils';
import type { AccessoryFit } from '@singularity/pmd-contracts';
import { FIGURE_SNAPSHOT } from '../../../../core/services/figure-snapshot/figure-snapshot';
import { BALANCE } from '../../../config/balance.config';
import { PortraitLoaderService } from '../../../lib/portraits/portrait-loader.service';
import { loadSpeciesArt, type PortraitSubject, type SpeciesArtStatus } from '../../../lib/portraits/species-portrait';
import type { SpriteVariant } from '../../../lib/sprites/sprite-variant';
import type { Direction8 } from '../../../types/grid';
import { SpeciesArtNoteComponent } from '../../species-art-note/species-art-note.component';

/** Whom the strip draws: read off the roster entry, never `WardrobeData.species` (a nickname). */
export interface WardrobeFigure {
    readonly species: string;
    readonly variant: SpriteVariant;
    readonly portrait: PortraitSubject;
}

/**
 * The facings the strip shows, front to back down the right side. The left
 * side is the right side mirrored (`ACCESSORY_FIT_RULES.facingsMirrored`),
 * so it would show nothing new.
 */
export const WARDROBE_PREVIEW_FACINGS: readonly Direction8[] = ['down', 'down-right', 'right', 'up-right', 'up'];

/** Each facing's name, the picture's text alternative. */
const FACING_KEYS: Readonly<Partial<Record<Direction8, string>>> = {
    'down': 'story.wardrobe.preview.down',
    'down-right': 'story.wardrobe.preview.down-right',
    'right': 'story.wardrobe.preview.right',
    'up-right': 'story.wardrobe.preview.up-right',
    'up': 'story.wardrobe.preview.up',
};

interface Shot {
    readonly facing: Direction8;
    readonly label: string;
    /** The game's picture of this facing; null until drawn, or when it could not be. */
    readonly url: string | null;
}

/**
 * The wardrobe's preview strip (parent #7316): the Pokémon in the DRAFT look
 * (what it wears and each slot's nudge, unsaved), one picture per facing,
 * drawn by the running game through `FIGURE_SNAPSHOT`.
 *
 * A change is drawn once it settles: every change restarts a
 * `BALANCE.wardrobePreviewDebounceMs` wait, so five presses on the nudge pad
 * ask the game for one set of pictures, not five. A set that comes back
 * after a newer change was asked for is dropped. The old pictures stay up
 * while the new ones are drawn, so nothing flashes.
 *
 * When the game draws nothing (no scene, a headless renderer, a species with
 * no sprites), the strip shows the portrait instead, with the art note
 * (`SpeciesArtNoteComponent`: "Portrait only", "No art yet"), as every other
 * surface that presents a Pokémon does.
 */
@Component({
    selector: 'app-wardrobe-preview',
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [SpeciesArtNoteComponent],
    template: `
        <div class="strip" role="group" [attr.aria-label]="t('story.wardrobe.preview.label')">
            @if (fallback()) {
            <span class="shot portrait">
                @if (portraitUrl(); as url) {
                <img [src]="url" [alt]="t('story.wardrobe.preview.portrait')" />
                } @else {
                <span class="unknown" role="img" [attr.aria-label]="t('story.wardrobe.preview.portrait')">?</span>
                }
            </span>
            <span class="art"><app-species-art-note [status]="artStatus()" /></span>
            } @else {
            @for (shot of shots(); track shot.facing) {
            <span class="shot">
                @if (shot.url; as url) {
                <img [src]="url" [alt]="shot.label" />
                } @else {
                <span class="unknown" role="img" [attr.aria-label]="shot.label"></span>
                }
            </span>
            }
            }
        </div>
    `,
    styles: [`
        :host { display: block; }
        .strip { display: flex; align-items: center; justify-content: center; gap: 4px; min-height: 48px; }
        .shot { flex: 0 1 48px; height: 48px; display: grid; place-items: center; }
        .shot img { max-width: 100%; max-height: 100%; image-rendering: pixelated; object-fit: contain; }
        .portrait img { width: 40px; height: 40px; }
        .unknown { font-size: calc(16px * var(--ui-font-scale, 1)); line-height: 1.2; opacity: 0.6; }
        .art { font-size: max(var(--ui-text-floor, 0px), calc(11px * var(--ui-font-scale, 1))); line-height: 1.2; }
    `],
})
export class WardrobePreviewComponent {
    private readonly trans = inject(TranslationService);
    private readonly snapshot = inject(FIGURE_SNAPSHOT);
    private readonly portraits = inject(PortraitLoaderService);

    /** Whom to draw; null while the roster entry loads, or when it is not found. */
    readonly figure = input<WardrobeFigure | null>(null);
    /** What the draft wears. */
    readonly ids = input<readonly string[]>([]);
    /** The draft's nudges. */
    readonly fit = input<AccessoryFit>({});

    protected readonly shots = signal<readonly Shot[]>(this.emptyShots());
    /** Every facing came back empty: the portrait stands in. */
    protected readonly fallback = signal(false);
    protected readonly portraitUrl = signal<string | null>(null);
    protected readonly artStatus = signal<SpeciesArtStatus | null>(null);

    private timer: ReturnType<typeof setTimeout> | undefined;
    /** The newest change's number: a set drawn for an older one is dropped. */
    private serial = 0;
    /** The figure whose portrait was looked up already. */
    private portraitFor: WardrobeFigure | null = null;

    constructor() {
        effect(() => {
            const figure = this.figure();
            const ids = this.ids();
            const fit = this.fit();
            untracked(() => this.schedule(figure, ids, fit));
        });
        inject(DestroyRef).onDestroy(() => {
            clearTimeout(this.timer);
            this.serial++;
        });
    }

    protected t(key: string): string {
        return this.trans.instant(key) as string;
    }

    private emptyShots(): Shot[] {
        return WARDROBE_PREVIEW_FACINGS.map(facing => ({ facing, label: this.t(FACING_KEYS[facing] ?? ''), url: null }));
    }

    private schedule(figure: WardrobeFigure | null, ids: readonly string[], fit: AccessoryFit): void {
        clearTimeout(this.timer);
        const serial = ++this.serial;
        if (!figure) return;
        this.timer = setTimeout(() => void this.draw(serial, figure, ids, fit), BALANCE.wardrobePreviewDebounceMs);
    }

    private async draw(serial: number, figure: WardrobeFigure, ids: readonly string[], fit: AccessoryFit): Promise<void> {
        const urls = await Promise.all(
            WARDROBE_PREVIEW_FACINGS.map(facing =>
                this.snapshot({ species: figure.species, variant: figure.variant, accessories: ids, fit, facing }).catch(() => null),
            ),
        );
        if (serial !== this.serial) return;
        this.shots.set(WARDROBE_PREVIEW_FACINGS.map((facing, i) => ({
            facing,
            label: this.t(FACING_KEYS[facing] ?? ''),
            url: urls[i],
        })));
        const none = urls.every(url => !url);
        this.fallback.set(none);
        if (none) await this.loadPortrait(figure);
    }

    private async loadPortrait(figure: WardrobeFigure): Promise<void> {
        if (this.portraitFor === figure) return;
        this.portraitFor = figure;
        const art = await loadSpeciesArt(this.portraits, figure.portrait);
        if (this.portraitFor !== figure) return;
        this.portraitUrl.set(art.url);
        this.artStatus.set(art.status);
    }
}
