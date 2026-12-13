import {
    ChangeDetectionStrategy,
    Component,
    DestroyRef,
    computed,
    inject,
    input,
    resource,
    signal,
} from '@angular/core';
import { PortraitLoaderService } from '../../../../../../shared/lib/portraits/portrait-loader.service';
import { speciesPortrait } from '../../../../../../shared/lib/portraits/species-portrait';
import type { SpeciesPortraitSource } from '../../../../../../shared/lib/portraits/species-portrait';
import { onReducedMotionChange, prefersReducedMotion } from '../../../../../../shared/lib/motion/reduced-motion';
import { SpeciesArtCache } from '../../../../../../shared/components/species-art-note/species-art-cache';
import { WildlifeTileComponent } from './wildlife-tile.component';
import { visibleWildSpecies, type GateWildlife } from './wildlife';

/** How many faces are asked for at once: enough to fill a tier quickly, few enough to abort cheaply. */
const FACE_BATCH = 4;

/**
 * The gate's Local wildlife section (doc 69 §4.1, ticket G3).
 *
 * The tiers are synchronous (`gateWildlife`, memoised per dungeon); what is
 * ASYNC is the faces. An Angular `resource()` keyed on the selected dungeon
 * asks `SpeciesArtCache` for the visible species, a few at a time. Tiles
 * render as named skeletons and fill as faces land; changing the selection
 * aborts the previous load between batches, and the cache keeps whatever
 * already landed, so going back to a place shows its faces at once.
 *
 * Screen readers: the section is a heading (or, inside the detail pane's
 * Local wildlife disclosure, that disclosure's header: `headed` false) and
 * one list per tier, each
 * named by its tier ("Common: 6"), and every tile carries its species' name
 * (or, hidden, "Rare: found after your first clear") in text.
 */
@Component({
    selector: 'app-set-out-wildlife',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [WildlifeTileComponent],
    host: {
        '[class.wildlife-still]': 'still()',
        '[attr.aria-busy]': 'faces.isLoading() ? "true" : null',
    },
    template: `
        @if (wildlife(); as w) {
            @if (headed()) {
            <h4 class="section">{{ w.heading }}</h4>
            }
            @for (tier of w.tiers; track tier.tier) {
                <div class="tier" [attr.data-tier]="tier.tier">
                    <span class="tier-label" [id]="tierId(tier.tier)">{{ tier.label }}</span>
                    <ul class="tiles" [attr.aria-labelledby]="tierId(tier.tier)">
                        @if (tier.hidden) {
                            <li><app-wildlife-tile state="hidden" [label]="tier.hiddenLabel" /></li>
                        } @else {
                            @for (species of tier.species; track species) {
                                <li>
                                    <app-wildlife-tile
                                        [state]="stateOf(species)"
                                        [url]="faceUrl(species)"
                                        [label]="species" />
                                </li>
                            }
                        }
                    </ul>
                </div>
            }
            @if (w.note) {
                <p class="note">{{ w.note }}</p>
            }
        }
    `,
    styles: [
        `
            :host {
                display: block;
                margin-bottom: calc(10px * var(--ui-chrome, 1));
            }

            .section {
                margin: var(--ui-space-4) 0 var(--ui-space-2);
                font-size: 12px;
                letter-spacing: 0.06em;
                text-transform: uppercase;
                color: var(--pmd-gold-bright);
            }

            .tier {
                display: grid;
                grid-template-columns: 84px minmax(0, 1fr);
                align-items: start;
                gap: var(--ui-space-4);
                margin-bottom: var(--ui-space-3);
            }

            .tier-label {
                padding-top: var(--ui-space-5);
                font-size: 12px;
                line-height: 1.2;
            }

            .tier[data-tier='rare'] .tier-label,
            .tier[data-tier='veryRare'] .tier-label {
                color: var(--pmd-gold-bright);
            }

            .tiles {
                list-style: none;
                margin: 0;
                padding: 0;
                display: flex;
                flex-wrap: wrap;
                gap: var(--ui-space-2);
            }

            .note {
                margin: var(--ui-space-1) 0 0;
                font-size: 12px;
                line-height: 1.25;
                color: var(--pmd-info);
            }
        `,
    ],
})
export class SetOutWildlifeComponent {
    readonly wildlife = input<GateWildlife | null>(null);
    /** Draw the section's own heading; false where a disclosure header already names it. */
    readonly headed = input(true);

    /** Overridable for a spec; the real one reads the CDN manifest. */
    protected readonly cache = new SpeciesArtCache(inject<SpeciesPortraitSource>(PortraitLoaderService));

    protected readonly still = signal(prefersReducedMotion());

    private readonly species = computed(() => visibleWildSpecies(this.wildlife()));

    /** Keyed on the dungeon; a new selection aborts the old load between batches. */
    protected readonly faces = resource({
        params: () => {
            const wildlife = this.wildlife();
            const species = this.species();
            return wildlife && species.length > 0 ? { key: wildlife.key, species } : undefined;
        },
        loader: async ({ params, abortSignal }) => {
            const pending = params.species.filter(species => !this.cache.has(speciesPortrait(species)));
            for (let i = 0; i < pending.length; i += FACE_BATCH) {
                if (abortSignal.aborted) break;
                await this.cache.load(pending.slice(i, i + FACE_BATCH).map(speciesPortrait));
            }
            return params.key;
        },
    });

    constructor() {
        const stop = onReducedMotionChange(() => this.still.set(prefersReducedMotion()));
        inject(DestroyRef).onDestroy(stop);
    }

    protected tierId(tier: string): string {
        return `set-out-wild-${tier}`;
    }

    /**
     * A wild species' face: the species, not a particular Pokémon, so its
     * base coat (a wild shiny is a roll on the floor, never a list entry).
     */
    protected faceUrl(species: string): string | null {
        return this.cache.url(speciesPortrait(species));
    }

    protected stateOf(species: string): 'face' | 'loading' | 'none' {
        if (!this.cache.has(speciesPortrait(species))) return 'loading';
        return this.faceUrl(species) ? 'face' : 'none';
    }
}
