import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { TranslationService } from '@singularity/ngx-utils';
import type { Direction8 } from '../../../types/grid';
import { SpeciesArtNoteComponent } from '../../species-art-note/species-art-note.component';
import { WARDROBE_FACINGS, WardrobePictures } from './wardrobe-pictures';
import { WardrobeShotComponent } from './wardrobe-shot.component';

/** Each facing's name, the picture's text alternative. */
const FACING_KEYS: Readonly<Record<Direction8, string>> = {
    'down': 'story.wardrobe.preview.down',
    'down-right': 'story.wardrobe.preview.down-right',
    'right': 'story.wardrobe.preview.right',
    'up-right': 'story.wardrobe.preview.up-right',
    'up': 'story.wardrobe.preview.up',
    'up-left': 'story.wardrobe.preview.up-left',
    'left': 'story.wardrobe.preview.left',
    'down-left': 'story.wardrobe.preview.down-left',
};

/**
 * The Pieces tab's preview strip (parent #7316): the Pokémon in the draft
 * look (`WardrobePictures`), all 8 facings, one row on a desktop and two on a
 * phone held upright. When the game draws nothing, the portrait stands in
 * with its art note (`SpeciesArtNoteComponent`), as on every other surface
 * that presents a Pokémon. The Adjust tab shows the same pictures as its
 * direction picker.
 */
@Component({
    selector: 'app-wardrobe-preview',
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [SpeciesArtNoteComponent, WardrobeShotComponent],
    template: `
        <div class="strip" [class.fallback]="pictures.fallback()" role="group" [attr.aria-label]="t('story.wardrobe.preview.label')">
            @if (pictures.fallback()) {
            <span class="shot portrait">
                @if (pictures.portraitUrl(); as url) {
                <img [src]="url" [alt]="t('story.wardrobe.preview.portrait')" />
                } @else {
                <span class="unknown" role="img" [attr.aria-label]="t('story.wardrobe.preview.portrait')">?</span>
                }
            </span>
            <span class="art"><app-species-art-note [status]="pictures.artStatus()" /></span>
            } @else {
            @for (facing of facings; track facing) {
            <app-wardrobe-shot class="shot" [facing]="facing" [alt]="t(facingKeys[facing])" />
            }
            }
        </div>
    `,
    styles: [`
        :host { display: block; flex: none; }
        .strip { display: grid; grid-template-columns: repeat(8, minmax(0, 1fr)); gap: 4px; }
        .strip.fallback { display: flex; align-items: center; justify-content: center; min-height: 48px; }
        .portrait img { width: 40px; height: 40px; image-rendering: pixelated; object-fit: contain; }
        .unknown { font-size: calc(16px * var(--ui-font-scale, 1)); line-height: 1.2; opacity: 0.6; }
        .art { font-size: max(var(--ui-text-floor, 0px), calc(11px * var(--ui-font-scale, 1))); line-height: 1.2; }
        @media (max-width: 500px) {
            .strip { grid-template-columns: repeat(4, minmax(0, 1fr)); }
        }
    `],
})
export class WardrobePreviewComponent {
    private readonly trans = inject(TranslationService);
    protected readonly pictures = inject(WardrobePictures);
    protected readonly facings = WARDROBE_FACINGS;
    protected readonly facingKeys = FACING_KEYS;

    protected t(key: string): string {
        return this.trans.instant(key) as string;
    }
}
