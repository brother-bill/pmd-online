import { ChangeDetectionStrategy, Component, computed, effect, inject, input, signal } from '@angular/core';
import { PortraitLoaderService } from '../../../../../shared/lib/portraits/portrait-loader.service';
import {
    loadSpeciesPortraitUrl,
    portraitOf,
    portraitSubjectKey,
    type PortraitLooks,
    type PortraitSubject,
} from '../../../../../shared/lib/portraits/species-portrait';
import { bodyFaceSpecies } from '../../../../../shared/lib/pokemon-data';

/**
 * A species' face for the dungeon HUD (doc 69 §3 [A] and [G]): the leader's
 * ring and every team card. The `Normal` face through the shared loader,
 * which caches and dedupes, so a card re-rendering every turn asks for
 * nothing new. A "?" until (or unless) the face arrives.
 *
 * The face is the forme the body is in NOW (`forme`: the entity's
 * `formeSpecies`, a peer's presence `fm`, through `bodyFaceSpecies`), so
 * Relic Song turns a Meloetta's face to Pirouette and back with its body
 * (owner playtest 2026-12-10). A forme with no portrait of its own shows its
 * base forme's (`portraitVariantsFor` lists the base after it).
 *
 * Within that forme it is the Pokémon's own face: its shiny coat, and its
 * `looks` (the form it arrived as, its alternate colors, a Spinda's spots).
 *
 * Always decoration: the name is printed beside it, so the host is
 * `aria-hidden`. A downed teammate's face is greyscale, and the card says
 * "Down" in words as well (WCAG 1.4.1).
 *
 * The host takes its size from the consumer (width and height on the host).
 */
@Component({
    selector: 'app-dungeon-hud-portrait',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    host: { 'aria-hidden': 'true', '[class.down]': 'down()' },
    template: `
        @if (url(); as src) {
        <img class="face" alt="" [src]="src" />
        } @else {
        <span class="placeholder">?</span>
        }
    `,
    styles: [
        `
            :host {
                display: flex;
                align-items: center;
                justify-content: center;
                overflow: hidden;
                box-sizing: border-box;
                background: var(--dhud-track);
                image-rendering: pixelated;
            }

            .face {
                display: block;
                width: 100%;
                height: 100%;
                object-fit: cover;
                image-rendering: pixelated;
            }

            .placeholder {
                color: var(--dhud-text-dim);
                font-size: calc(14px * var(--ui-font-scale, 1));
                line-height: 1;
            }

            :host(.down) .face {
                filter: grayscale(1);
                opacity: 0.75;
            }
        `,
    ],
})
export class DungeonHudPortraitComponent {
    private readonly portraits = inject(PortraitLoaderService);

    readonly species = input.required<string>();
    /** The forme the body is in (`DungeonEntity.formeSpecies`, presence `fm`); absent = its base. */
    readonly forme = input<string | undefined>(undefined);
    /** The body's `megaForme` or a peer's presence `mega`: a Primal has a face of its own (doc 109). */
    readonly mega = input<string | undefined>(undefined);
    readonly shiny = input(false);
    /** The body's `DungeonEntity.looks`, or a teammate's presence row (`lk`, `sp`, `gd`); absent = none. */
    readonly looks = input<PortraitLooks | undefined>(undefined);
    readonly down = input(false);

    protected readonly url = signal<string | null>(null);

    /** Whose face, or null for no species. Equal by key: a presence row is a new object on every tick. */
    private readonly subject = computed<PortraitSubject | null>(
        () => {
            if (!this.species()) return null;
            const species = bodyFaceSpecies(this.species(), this.forme(), this.mega());
            const { arrivedAs, look, lk, spotSeed, sp, gender, gd } = this.looks() ?? {};
            return portraitOf({ arrivedAs, look, lk, spotSeed, sp, gender, gd, species, shiny: this.shiny() });
        },
        { equal: (a, b) => a === b || (!!a && !!b && portraitSubjectKey(a) === portraitSubjectKey(b)) },
    );

    constructor() {
        effect(onCleanup => {
            const subject = this.subject();
            let live = true;
            onCleanup(() => (live = false));
            this.url.set(null);
            if (!subject) return;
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
