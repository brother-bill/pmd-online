import {
    ChangeDetectionStrategy,
    Component,
    computed,
    inject,
    signal,
} from '@angular/core';
import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { PARTNER_CANDIDATES } from '../../../config/partner-registry';
import { getPMDSpriteInfo } from '../../../lib/pokemon-data';
import { PortraitLoaderService } from '../../../lib/dungeon/dungeon-player/portrait-loader.service';

export interface PartnerSelectData {
    /** The quiz-assigned starter — can't also be the partner. */
    excludeSpecies: string;
}

interface PartnerCard {
    species: string;
    dexId: string;
    portraitUrl: string | null;
}

/**
 * One-time partner pick after the first personality quiz (doc 13 §2: the
 * quiz yields a starter PAIR — the second pokemon is the Partner, the
 * story's emotional center). No cancel: the player must choose. Closes
 * with the chosen species name.
 */
@Component({
    selector: 'app-partner-select-dialog',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    template: `
        <div class="partner-dialog">
            <h2 class="title">Choose your partner!</h2>
            <p class="subtitle">
                A partner walks beside you through every dungeon. Choose well — this bond is
                for the whole journey.
            </p>
            <div class="card-grid" role="listbox" aria-label="Partner candidates">
                @for (card of cards(); track card.species) {
                    <button
                        class="card"
                        role="option"
                        [attr.aria-selected]="selected() === card.species"
                        [class.selected]="selected() === card.species"
                        (click)="select(card.species)">
                        @if (card.portraitUrl) {
                            <img class="card-portrait" [src]="card.portraitUrl" [alt]="''" />
                        } @else {
                            <span class="card-portrait placeholder">?</span>
                        }
                        <span class="card-name">{{ card.species }}</span>
                    </button>
                }
            </div>
            <button class="confirm" [disabled]="!selected()" (click)="confirm()">
                {{ selected() ? 'Team up with ' + selected() + '!' : 'Pick a partner…' }}
            </button>
        </div>
    `,
    styles: [
        `
            :host {
                display: block;
            }

            .partner-dialog {
                display: flex;
                flex-direction: column;
                width: 440px;
                /* Screen-space pane: the canvas-follow zoom multiplies px
                   AND viewport units, so vh needs the zoom-inv correction
                   (see pmd-ui-scaling) or the frame overflows the screen */
                max-width: calc(92vw * var(--ui-dialog-zoom-inv, 0.3333));
                /* Fixed height: the grid scrolls, the frame never jumps */
                height: calc(72dvh * var(--ui-dialog-zoom-inv, 0.3333));
                background: rgba(16, 24, 48, 0.97);
                border: 3px solid #f8f8f8;
                border-radius: 8px;
                padding: 14px 18px;
                font-family: 'Pokemon-MD', sans-serif;
                color: white;
                image-rendering: pixelated;
            }

            .title {
                margin: 0 0 2px;
                font-size: 18px;
                font-weight: normal;
            }

            .subtitle {
                margin: 0 0 10px;
                font-size: 11px;
                opacity: 0.75;
            }

            .card-grid {
                flex: 1;
                display: grid;
                /* 3-up at the 440px design width (was 4-up at 92px minmax —
                   too dense to tap on phones), bigger cards + portraits */
                grid-template-columns: repeat(auto-fill, minmax(122px, 1fr));
                gap: 8px;
                overflow-y: auto;
                padding: 2px;
            }

            .card {
                display: flex;
                flex-direction: column;
                align-items: center;
                gap: 4px;
                padding: 8px 4px;
                background: rgba(255, 255, 255, 0.06);
                border: 2px solid rgba(255, 255, 255, 0.25);
                border-radius: 6px;
                color: white;
                font-family: 'Pokemon-MD', sans-serif;
                cursor: pointer;
            }

            .card:hover {
                border-color: rgba(255, 255, 255, 0.6);
            }

            .card.selected {
                border-color: #ffd54f;
                background: rgba(255, 213, 79, 0.12);
            }

            .card-portrait {
                width: 64px;
                height: 64px;
                image-rendering: pixelated;
                border-radius: 4px;
            }

            .card-portrait.placeholder {
                display: grid;
                place-items: center;
                background: rgba(255, 255, 255, 0.1);
                font-size: 20px;
            }

            .card-name {
                font-size: 12px;
            }

            .confirm {
                margin-top: 10px;
                padding: 10px;
                background: #2d4373;
                border: 2px solid #f8f8f8;
                border-radius: 6px;
                color: white;
                font-family: 'Pokemon-MD', sans-serif;
                font-size: 13px;
                cursor: pointer;
            }

            .confirm:disabled {
                opacity: 0.45;
                cursor: not-allowed;
            }
        `,
    ],
})
export class PartnerSelectDialogComponent {
    private readonly dialogRef = inject<DialogRef<string>>(DialogRef);
    private readonly data = inject<PartnerSelectData>(DIALOG_DATA);
    private readonly portraits = inject(PortraitLoaderService);

    protected readonly selected = signal<string | null>(null);
    private readonly portraitUrls = signal<ReadonlyMap<string, string>>(new Map());

    private readonly candidates = PARTNER_CANDIDATES.filter(
        s => s.toLowerCase() !== this.data.excludeSpecies.toLowerCase(),
    );

    protected readonly cards = computed((): PartnerCard[] => {
        const urls = this.portraitUrls();
        return this.candidates.map(species => ({
            species,
            dexId: getPMDSpriteInfo(species).spriteId,
            portraitUrl: urls.get(species) ?? null,
        }));
    });

    constructor() {
        void this.loadPortraits();
    }

    protected select(species: string): void {
        this.selected.set(species);
    }

    protected confirm(): void {
        const pick = this.selected();
        if (pick) this.dialogRef.close(pick);
    }

    /** Best-effort card portraits; a missing one degrades to a placeholder. */
    private async loadPortraits(): Promise<void> {
        await Promise.all(
            this.candidates.map(async species => {
                try {
                    const id = getPMDSpriteInfo(species).spriteId;
                    const { variant } = await this.portraits.getTraitsForVariant(id);
                    if (!variant || variant.traits.length === 0) return;
                    const trait =
                        variant.traits.find(t => t.toLowerCase() === 'normal') ??
                        variant.traits[0];
                    await this.portraits.preloadTraits(id, variant, [trait]);
                    this.portraitUrls.update(m =>
                        new Map(m).set(species, this.portraits.buildImageUrl(id, variant, trait)),
                    );
                } catch {
                    /* placeholder card */
                }
            }),
        );
    }
}
