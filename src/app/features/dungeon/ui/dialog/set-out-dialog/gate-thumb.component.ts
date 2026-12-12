import { ChangeDetectionStrategy, Component, Injectable, computed, effect, inject, input, signal } from '@angular/core';
import { AssetService } from '../../../../../core/services/asset.service';
import { PortraitLoaderService } from '../../../../../shared/lib/portraits/portrait-loader.service';
import { gateThumbSource, type GateThumbSource } from '../../../lib/gate/gate-thumb';
import { SpeciesArtCache } from '../../../../../shared/components/species-art-note/species-art-cache';
import { speciesPortrait } from '../../../../../shared/lib/portraits/species-portrait';
import { RegionIconComponent } from '../../../../../shared/components/region-icon/region-icon.component';
import { REGION_ICON_IDS, type RegionIconId } from '../../../../../shared/components/region-icon/region-icon.types';

/**
 * The gate's boss portraits, one cache for every row of every open of the
 * gate this session (a cleared place's thumbnail falls back to its boss).
 */
@Injectable({ providedIn: 'root' })
export class GateThumbArtService {
    readonly bosses = new SpeciesArtCache(inject(PortraitLoaderService));
}

/**
 * A place's 64x48 thumbnail in the gate's list (doc 69 §4 [O], ticket G7),
 * down the fallback chain `gateThumbSource` decides: the tileset thumbnail
 * once published, the boss once cleared, the region's icon, the row glyph.
 *
 * Always decorative (`aria-hidden`): the row's name says the place, and the
 * thumbnail never carries a fact the row's words do not.
 */
@Component({
    selector: 'app-gate-thumb',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [RegionIconComponent],
    host: {
        'aria-hidden': 'true',
        '[attr.data-source]': 'source().kind',
    },
    template: `
        @switch (source().kind) {
            @case ('thumb') {
                <img class="art" [src]="thumbUrl()" alt="" width="64" height="48" (error)="thumbFailed.set(true)" />
            }
            @case ('boss') {
                @if (bossUrl(); as url) {
                    <img class="art boss" [src]="url" alt="" width="40" height="40" />
                } @else {
                    <span class="glyph">{{ glyph() }}</span>
                }
            }
            @case ('region') {
                <app-region-icon [region]="regionIcon()!" [size]="32" />
            }
            @default {
                <span class="glyph">{{ glyph() }}</span>
            }
        }
    `,
    styles: [
        `
            :host {
                flex: none;
                display: flex;
                align-items: center;
                justify-content: center;
                /* Sized by the row that holds it (the compact gate list
                   asks for less); the art scales to fit, pixelated. */
                width: var(--gate-thumb-w, 64px);
                height: var(--gate-thumb-h, 48px);
                overflow: hidden;
                border: 1px solid rgba(255, 255, 255, 0.2);
                border-radius: var(--ui-radius-sm);
                background: rgba(0, 0, 0, 0.25);
                line-height: 1;
            }

            .art {
                display: block;
                max-width: 100%;
                max-height: 100%;
                object-fit: contain;
                image-rendering: pixelated;
            }

            app-region-icon {
                transform: scale(var(--gate-thumb-icon-scale, 1));
            }

            .boss {
                border-radius: var(--ui-radius-sm);
            }

            .glyph {
                font-size: var(--gate-thumb-glyph, 16px);
            }
        `,
    ],
})
export class GateThumbComponent {
    private readonly assets = inject(AssetService);
    private readonly art = inject(GateThumbArtService);

    readonly tileset = input<string | null>(null);
    readonly bossSpecies = input<string | null>(null);
    readonly cleared = input(false);
    readonly unlocked = input(true);
    readonly regionId = input<string | null>(null);
    readonly glyph = input('');

    protected readonly thumbFailed = signal(false);

    protected readonly source = computed<GateThumbSource>(() =>
        gateThumbSource({
            tileset: this.tileset(),
            bossSpecies: this.bossSpecies(),
            cleared: this.cleared(),
            unlocked: this.unlocked(),
            regionId: this.regionIcon(),
            glyph: this.glyph(),
            thumbFailed: this.thumbFailed(),
            bossMissing: this.bossMissing(),
        }),
    );

    protected readonly thumbUrl = computed(() => {
        const source = this.source();
        return source.kind === 'thumb' ? this.assets.getAssetUrl(source.path) : '';
    });

    protected readonly bossUrl = computed(() => {
        // A gate's boss is a species in the dungeon's data, never one the player has.
        const species = this.bossSpecies();
        return species ? this.art.bosses.url(speciesPortrait(species)) : null;
    });

    /** Known to have no portrait: the chain moves on to the region icon. */
    private readonly bossMissing = computed(() => {
        const species = this.bossSpecies();
        return !!species && this.art.bosses.has(speciesPortrait(species)) && !this.art.bosses.url(speciesPortrait(species));
    });

    /** Only an id the icon set draws; anything else falls through to the glyph. */
    protected readonly regionIcon = computed<RegionIconId | null>(() => {
        const id = this.regionId() as RegionIconId | null;
        return id && REGION_ICON_IDS.includes(id) ? id : null;
    });

    constructor() {
        // The boss face is asked for only when the chain would show it.
        effect(() => {
            const species = this.bossSpecies();
            if (species && this.cleared() && this.unlocked() && this.source().kind === 'boss') {
                void this.art.bosses.load([speciesPortrait(species)]);
            }
        });
    }
}
