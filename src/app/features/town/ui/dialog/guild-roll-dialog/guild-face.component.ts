import { ChangeDetectionStrategy, Component, computed, effect, inject, input, signal } from '@angular/core';
import type { GuildEmblem, PlayerCard } from '@singularity/pmd-contracts';
import { PortraitLoaderService } from '../../../../../shared/lib/portraits/portrait-loader.service';
import { loadSpeciesPortraitUrl, speciesPortrait } from '../../../../../shared/lib/portraits/species-portrait';
import { GuildEmblemComponent } from '../../guild-emblem/guild-emblem.component';
import { guildGround } from '../../guild-emblem/guild-ground';

/**
 * A player's face on the Guild Roll: their party leader's portrait, or their
 * pseudonym's when they have no leader, on the Guild's color. A player card
 * names a species only, with no coat, so it is the species' own face. With
 * neither, or no portrait of it, the Guild's emblem stands in.
 *
 * Decoration: the player's name is beside it.
 */
@Component({
    selector: 'app-guild-face',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [GuildEmblemComponent],
    host: { 'aria-hidden': 'true', '[style.background]': 'ground()' },
    template: `
        @if (url(); as src) {
        <img alt="" [src]="src" (error)="url.set(null)" />
        } @else {
        <app-guild-emblem class="stand-in" [emblem]="emblem()" />
        }
    `,
    styles: [
        `
            :host {
                display: flex;
                flex: none;
                align-items: center;
                justify-content: center;
                box-sizing: border-box;
                width: calc(36px * var(--ui-font-scale, 1));
                height: calc(36px * var(--ui-font-scale, 1));
                overflow: hidden;
                border: 2px solid var(--guild-face-frame, rgba(168, 192, 255, 0.6));
                border-radius: 6px;
            }

            img {
                display: block;
                width: 100%;
                height: 100%;
                image-rendering: pixelated;
            }

            .stand-in {
                font-size: calc(26px * var(--ui-font-scale, 1));
            }
        `,
    ],
})
export class GuildFaceComponent {
    readonly player = input.required<Pick<PlayerCard, 'leaderSpecies' | 'aliasAvatar'>>();
    readonly emblem = input.required<GuildEmblem>();

    private readonly portraits = inject(PortraitLoaderService);
    private readonly species = computed(() => this.player().leaderSpecies || this.player().aliasAvatar || null);

    protected readonly ground = computed(() => guildGround(this.emblem().primary).strong);
    protected readonly url = signal<string | null>(null);

    constructor() {
        effect(onCleanup => {
            const species = this.species();
            let live = true;
            onCleanup(() => (live = false));
            this.url.set(null);
            if (species === null) return;
            loadSpeciesPortraitUrl(this.portraits, speciesPortrait(species))
                .then(url => {
                    if (live) this.url.set(url);
                })
                .catch(() => {
                    /* the emblem stays: a portrait is best-effort */
                });
        });
    }
}
