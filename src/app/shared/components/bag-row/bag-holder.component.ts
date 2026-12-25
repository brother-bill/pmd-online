import { ChangeDetectionStrategy, Component, computed, effect, inject, input, signal } from '@angular/core';
import { TranslationService } from '@singularity/ngx-utils';
import { PAGE_LANGUAGE } from '../../../core/services/i18n/page-language';
import { PortraitLoaderService } from '../../lib/portraits/portrait-loader.service';
import { loadSpeciesPortraitUrl, portraitSubjectKey, type PortraitSubject } from '../../lib/portraits/species-portrait';
import { BAG_ROW_KEYS } from './bag-row-label';

/** The Pokémon on the team holding a bag list's item: whose face, and what the team calls it. */
export interface BagHolder {
    readonly portrait: PortraitSubject;
    readonly name: string;
}

/**
 * Who is holding the item on a bag row (owner 2026-12-24): the holder's face
 * and "Held by Charmander" in words, so the face is never the only cue. The
 * face is best-effort, a "?" until it arrives, and decoration: the row's
 * button says the same words in its `aria-label`.
 *
 * Every length is in `em` of the row's own font. The face is taller than a
 * line of text and gives the difference back in its margins, so a held row
 * is the height of every other row, which the windowed list measures by. A
 * host whose rows are shorter than 1.5em sets `--bag-row-face`. The words
 * take the name's lines (`--bag-row-lines`), and with
 * `--bag-row-holder-shrink` they wrap before the name does, down to their
 * longest word.
 */
@Component({
    selector: 'app-bag-holder',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    template: `
        <span class="face" aria-hidden="true">
            @if (url(); as src) {
            <img alt="" [src]="src" />
            } @else {
            ?
            }
        </span>
        <span class="words">{{ words() }}</span>
    `,
    styles: [
        `
            :host {
                display: inline-flex;
                align-items: center;
                gap: 0.35em;
                flex: 0 var(--bag-row-holder-shrink, 0) auto;
                max-width: 60%;
                margin-left: auto;
                min-width: min-content;
                color: var(--pmd-info);
            }

            .face {
                display: inline-flex;
                align-items: center;
                justify-content: center;
                flex: none;
                width: var(--bag-row-face, 1.5em);
                height: var(--bag-row-face, 1.5em);
                /* 0.6em of the row's height, whatever it draws. */
                margin-block: calc((0.6em - var(--bag-row-face, 1.5em)) / 2);
                overflow: hidden;
                border-radius: 3px;
                background: rgba(0, 0, 0, 0.35);
            }

            .face img {
                display: block;
                width: 100%;
                height: 100%;
                image-rendering: pixelated;
            }

            /* Never inside a word: Japanese breaks at its space too. */
            .words {
                display: -webkit-box;
                min-width: 0;
                overflow: hidden;
                overflow-wrap: break-word;
                word-break: keep-all;
                -webkit-box-orient: vertical;
                -webkit-line-clamp: var(--bag-row-lines, 1);
                line-clamp: var(--bag-row-lines, 1);
                line-height: var(--bag-row-line-height, inherit);
                font-size: max(var(--bag-row-small-min, 0px), 0.8em);
            }
        `,
    ],
})
export class BagHolderComponent {
    readonly portrait = input.required<PortraitSubject>();
    readonly name = input.required<string>();

    private readonly portraits = inject(PortraitLoaderService);
    private readonly trans = inject(TranslationService);
    private readonly language = inject(PAGE_LANGUAGE);

    protected readonly words = computed(() => {
        this.language();
        return String(this.trans.instant(BAG_ROW_KEYS.heldBy, { name: this.name() }));
    });

    /** The same face as an equal subject: a list that rebuilds its rows asks for nothing again. */
    private readonly subject = computed(() => this.portrait(), {
        equal: (a, b) => portraitSubjectKey(a) === portraitSubjectKey(b),
    });
    protected readonly url = signal<string | null>(null);

    constructor() {
        effect(onCleanup => {
            const subject = this.subject();
            let live = true;
            onCleanup(() => (live = false));
            this.url.set(null);
            loadSpeciesPortraitUrl(this.portraits, subject)
                .then(url => {
                    if (live) this.url.set(url);
                })
                .catch(() => {
                    /* the "?" stays: a portrait is best-effort */
                });
        });
    }
}
