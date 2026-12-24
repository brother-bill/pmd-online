import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { TranslationService } from '@singularity/ngx-utils';
import type { Direction8 } from '../../../types/grid';
import { WardrobePictures } from './wardrobe-pictures';

/**
 * One facing of the draft look, in the square every wardrobe picture shares
 * (`WardrobePictures.box`): placed by body pixels, so all of them are the
 * same scale and nothing shifts while a piece moves. A facing the game could
 * not draw says so in words, in its place.
 */
@Component({
    selector: 'app-wardrobe-shot',
    changeDetection: ChangeDetectionStrategy.OnPush,
    template: `
        @if (place(); as at) {
        <img [src]="at.url" [alt]="alt()" draggable="false"
            [style.left.%]="at.left" [style.top.%]="at.top" [style.width.%]="at.width" />
        } @else if (shot().missing) {
        <span class="note">@if (alt()) {<span class="sr-only">{{ alt() }}: </span>}{{ t('story.wardrobe.preview.not_drawn') }}</span>
        }
    `,
    styles: [`
        :host { position: relative; display: grid; place-items: center; width: 100%; aspect-ratio: 1; overflow: hidden; }
        img { position: absolute; max-width: none; height: auto; image-rendering: pixelated; pointer-events: none; }
        .note { font-size: max(var(--ui-text-floor, 0px), calc(10px * var(--ui-font-scale, 1))); line-height: 1.2; text-align: center; }
    `],
})
export class WardrobeShotComponent {
    private readonly trans = inject(TranslationService);
    private readonly pictures = inject(WardrobePictures);

    readonly facing = input.required<Direction8>();
    /** The picture's text alternative; empty inside a control that is named already. */
    readonly alt = input('');

    protected readonly shot = computed(() => this.pictures.shots()[this.facing()]);

    protected readonly place = computed(() => {
        const { picture } = this.shot();
        const box = this.pictures.box();
        if (!picture || !box) return null;
        return {
            url: picture.url,
            left: ((picture.x - box.x) / box.width) * 100,
            top: ((picture.y - box.y) / box.height) * 100,
            width: (picture.width / box.width) * 100,
        };
    });

    protected t(key: string): string {
        return this.trans.instant(key) as string;
    }
}
