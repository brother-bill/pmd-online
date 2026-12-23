import { ChangeDetectionStrategy, Component, computed, effect, inject, input } from '@angular/core';
import { TranslationService } from '@singularity/ngx-utils';
import { PAGE_LANGUAGE } from '../../../core/services/i18n/page-language';
import { TYPE_LABEL_KEYS } from '../../config/type-labels.config';
import { EXCLUSIVE_WHO_KEYS, exclusiveItemWho } from '../../lib/items/exclusive-item-who';
import { PortraitLoaderService } from '../../lib/portraits/portrait-loader.service';
import { speciesPortrait } from '../../lib/portraits/species-portrait';
import { mintId } from '../../lib/util/mint-id';
import { SpeciesArtCache } from '../species-art-note/species-art-cache';
import { TypeIconComponent } from '../type-icon/type-icon.component';

/**
 * Who can use an exclusive item: one sentence ("All of these can use it:")
 * and the list it names, each Pokémon a small portrait and its name, or the
 * item's type as its icon and name (`exclusiveItemWho`). The owner,
 * 2026-12-22: no mark on the item's icon or beside its name, the description
 * says it. Nothing at all for any other item, so a description places it
 * without asking first.
 *
 * Display only. A real list (`role="list"`, which `display: contents` and
 * `list-style: none` would otherwise lose), named by its sentence; the
 * pictures are decoration beside the names. It wraps, in `em` of its host's
 * text, one text line a row: `--exclusive-who-face` is the portrait's side
 * (1.2em, under the 1.35 line of the item box).
 *
 * A face keeps its square before its picture lands and when there is none,
 * so a name never moves. The portraits are asked for only when this is
 * drawn: a family is eight at most, once each for this instance.
 */
@Component({
    selector: 'app-exclusive-who',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [TypeIconComponent],
    host: { '[hidden]': 'who() === null' },
    template: `
        @if (who(); as who) {
        <span class="lead" [id]="leadId">{{ t(keys[who.kind]) }}</span>
        <span class="names" role="list" [attr.aria-labelledby]="leadId">
            @if (who.kind === 'type') {
            <span class="one" role="listitem"><app-type-icon [type]="who.type" />{{ t(typeKeys[who.type]) }}</span>
            } @else {
            @for (species of who.species; track species) {
            <span class="one" role="listitem"
                ><span class="face" aria-hidden="true">@if (face(species); as url) {<img alt="" [src]="url" />}</span
                >{{ species }}</span
            >
            }
            }
        </span>
        }
    `,
    styles: [
        `
            :host {
                display: flex;
                flex-wrap: wrap;
                align-items: center;
                column-gap: 0.45em;
                min-width: 0;
                --type-icon-size: var(--exclusive-who-face, 1.2em);
                --type-icon-pixel-size: var(--exclusive-who-face, 1.2em);
            }

            :host([hidden]) {
                display: none;
            }

            /* The names wrap on from the sentence, one flow. */
            .names {
                display: contents;
            }

            .one {
                display: inline-flex;
                align-items: center;
                gap: 0.2em;
                color: white;
                white-space: nowrap;
            }

            .face {
                flex: none;
                width: var(--exclusive-who-face, 1.2em);
                height: var(--exclusive-who-face, 1.2em);
                background: rgba(255, 255, 255, 0.12);
            }

            .face img {
                display: block;
                width: 100%;
                height: 100%;
                object-fit: contain;
                image-rendering: pixelated;
            }
        `,
    ],
})
export class ExclusiveWhoComponent {
    private readonly trans = inject(TranslationService);
    private readonly language = inject(PAGE_LANGUAGE);
    private readonly art = new SpeciesArtCache(inject(PortraitLoaderService));

    /** The item's registry id. */
    readonly itemId = input.required<string>();

    protected readonly keys = EXCLUSIVE_WHO_KEYS;
    protected readonly typeKeys = TYPE_LABEL_KEYS;
    protected readonly leadId = `exclusive-who-${mintId()}`;
    protected readonly who = computed(() => exclusiveItemWho(this.itemId()));

    constructor() {
        effect(() => {
            const who = this.who();
            if (who && who.kind !== 'type') void this.art.load(who.species.map(speciesPortrait));
        });
    }

    protected face(species: string): string | null {
        return this.art.url(speciesPortrait(species));
    }

    protected t(key: string): string {
        this.language();
        return String(this.trans.instant(key));
    }
}
