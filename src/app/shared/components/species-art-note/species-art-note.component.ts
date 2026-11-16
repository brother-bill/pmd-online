import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { TranslationService } from '@singularity/ngx-utils';
import { speciesArtKey } from '../../../features/dungeon/lib/dungeon-player/species-portrait';
import type { SpeciesArtStatus } from '../../../features/dungeon/lib/dungeon-player/species-portrait';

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
 */
@Component({
    selector: 'app-species-art-note',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    template: `
        @if (text(); as line) {
        <span class="art-note" [attr.data-art]="status()">{{ line }}</span>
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

    readonly status = input<SpeciesArtStatus | null | undefined>(null);

    protected readonly text = computed(() => {
        const status = this.status();
        return status ? (this.trans.instant(speciesArtKey(status)) as string) : '';
    });
}
