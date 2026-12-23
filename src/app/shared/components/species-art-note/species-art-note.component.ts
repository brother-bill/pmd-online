import { ChangeDetectionStrategy, Component, computed, effect, inject, input, signal } from '@angular/core';
import { TranslationService } from '@singularity/ngx-utils';
import { portraitSubjectKey, speciesArtKey } from '../../lib/portraits/species-portrait';
import type { PortraitSubject, SpeciesArtStatus } from '../../lib/portraits/species-portrait';
import { SpriteManifestService } from '../../lib/sprites/sprite-manifest.service';

/**
 * One line saying what art a Pokémon has (owner, 2026-10-20): "Full art",
 * "Portrait only" (it plays as the Substitute until SpriteCollab draws its
 * sprites) or "No art yet". Wherever a Pokémon is presented — the storage
 * panes, the register's detail and summary — so a Substitute in a dungeon
 * is never a surprise.
 *
 * The status comes from `loadSpeciesArt`, the same lookup that found the
 * portrait beside it. Null (not resolved yet, or nothing worth saying)
 * renders nothing. Plain words in the host's own type, never colour alone:
 * it is information, not a warning.
 *
 * Given its `subject` too, a shiny whose sprite has not been drawn says that
 * in place of "Full art" (owner, 2026-12-22: a shiny Koraidon walked the
 * town in its usual colors under a shiny portrait). It is read off the
 * sprite manifest (`SpriteManifestService.drawsShiny`), so the line goes
 * away once the art is on the CDN. Only the note on screen asks, because a
 * manifest is too big to fetch for a whole box.
 */
@Component({
    selector: 'app-species-art-note',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    template: `
        @if (text(); as line) {
        <span class="art-note" [attr.data-art]="shinyUndrawn() ? 'shiny-undrawn' : status()">{{ line }}</span>
        }
    `,
    styles: [
        `
            :host {
                display: inline;
            }

            .art-note {
                opacity: 0.85;
            }
        `,
    ],
})
export class SpeciesArtNoteComponent {
    private readonly trans = inject(TranslationService);
    private readonly sprites = inject(SpriteManifestService);

    readonly status = input<SpeciesArtStatus | null | undefined>(null);
    /** Whose art it is, where a shiny with no shiny sprite should say so. */
    readonly subject = input<PortraitSubject | null>(null);

    /**
     * The shiny whose sprite is in question, or null. Compared by key: a
     * template builds a new subject on every pass.
     */
    private readonly shiny = computed(
        () => {
            const subject = this.subject();
            return subject?.shiny && this.status() === 'full' ? subject : null;
        },
        { equal: (a, b) => a === b || (!!a && !!b && portraitSubjectKey(a) === portraitSubjectKey(b)) },
    );

    /** The key of the last shiny found to have no shiny sprite. */
    private readonly undrawn = signal<string | null>(null);

    protected readonly shinyUndrawn = computed(() => {
        const shiny = this.shiny();
        return shiny !== null && this.undrawn() === portraitSubjectKey(shiny);
    });

    protected readonly text = computed(() => {
        const status = this.status();
        if (!status) return '';
        return this.trans.instant(this.shinyUndrawn() ? 'speciesArt.shinyUndrawn' : speciesArtKey(status)) as string;
    });

    constructor() {
        effect(onCleanup => {
            const shiny = this.shiny();
            if (!shiny) return;
            let stale = false;
            onCleanup(() => (stale = true));
            void this.sprites.drawsShiny(shiny).then(drawn => {
                if (!stale && drawn === false) this.undrawn.set(portraitSubjectKey(shiny));
            });
        });
    }
}
