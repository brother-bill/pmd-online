import { ChangeDetectionStrategy, Component, inject, input } from '@angular/core';
import { DialogRef } from '@angular/cdk/dialog';
import { LibGameButtonDirective } from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';
import type { GuildEmblem, PlayerCard } from '@singularity/pmd-contracts';
import { CrashReportService } from '../../../../../core/services/crash-report/crash-report.service';
import { GuildHomesService } from '../../../services/guild-roll/guild-homes.service';
import { GuildEmblemComponent } from '../../guild-emblem/guild-emblem.component';
import { GuildFaceComponent } from './guild-face.component';
import { GuildSectionComponent } from './guild-section.component';

/**
 * The home of the week and the guildmates' open homes, on the caller's own
 * Guild's card (doc 102 §4 idea 6): the Guild's emblem beside whose week it
 * is, with Visit home, and under it every other home open to this player.
 * Visit closes the dialog and walks there, as a player card's does.
 *
 * It says nothing about a door that is shut, and nothing at all until the
 * open homes have been read.
 */
@Component({
    selector: 'app-guild-homes',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [LibGameButtonDirective, GuildEmblemComponent, GuildFaceComponent, GuildSectionComponent],
    template: `
        @if (homes.view(); as view) {
        <app-guild-section icon="home" [heading]="t('story.guild_roll.homes.heading')">
        <div class="home week">
            <app-guild-emblem class="week-emblem" [emblem]="emblem()" />
            @if (view.week; as week) {
            <p class="home-text">
                @if (week.own) {
                <span class="home-name">{{ t('story.guild_roll.homes.week-own') }}</span>
                } @else {
                <span class="home-name">{{ t('story.guild_roll.homes.week', { player: week.player.alias }) }}</span>
                @if (week.player.teamName) {
                <span class="home-detail">{{ week.player.teamName }}</span>
                }
                @if (week.changed) {
                <span class="home-detail changed">{{ t('story.guild_roll.homes.changed') }}</span>
                }
                }
            </p>
            @if (!week.own) {
            <button type="button" libGameBtn class="visit" [attr.aria-label]="visitName(week.player)" (click)="visit(week.player)">
                {{ t('story.player-card.visit-home.label') }}
            </button>
            }
            } @else {
            <p class="home-text">{{ t('story.guild_roll.homes.week-none') }}</p>
            }
        </div>
        <p class="note">{{ t('story.guild_roll.homes.note') }}</p>
        </app-guild-section>
        @if (view.others.length > 0) {
        <app-guild-section icon="home_work" [heading]="t('story.guild_roll.homes.list')">
        <ul class="homes">
            @for (home of view.others; track home.player.userId) {
            <li class="home">
                <app-guild-face [player]="home.player" [emblem]="emblem()" />
                <p class="home-text">
                    <span class="home-name">{{ home.player.alias }}</span>
                    @if (home.player.teamName) {
                    <span class="home-detail">{{ home.player.teamName }}</span>
                    }
                    @if (home.changed) {
                    <span class="home-detail changed">{{ t('story.guild_roll.homes.changed') }}</span>
                    }
                </p>
                <button type="button" libGameBtn variant="secondary" class="visit" [attr.aria-label]="visitName(home.player)" (click)="visit(home.player)">
                    {{ t('story.player-card.visit-home.label') }}
                </button>
            </li>
            }
        </ul>
        </app-guild-section>
        }
        }
    `,
    styles: [
        `
            :host {
                display: flex;
                flex-direction: column;
                gap: 8px;
            }

            :host:empty {
                display: none;
            }

            .homes {
                display: flex;
                flex-direction: column;
                gap: 6px;
                margin: 0;
                padding: 0;
                list-style: none;
            }

            .home {
                display: flex;
                align-items: center;
                gap: 8px;
            }

            .week-emblem {
                font-size: calc(48px * var(--ui-font-scale, 1));
            }

            .home-text,
            .note {
                margin: 0;
                font-size: calc(13px * var(--ui-font-scale, 1));
                line-height: 1.45;
            }

            .home-text {
                display: flex;
                flex: 1 1 0;
                flex-wrap: wrap;
                align-items: baseline;
                gap: 2px 10px;
                min-width: 0;
                overflow-wrap: anywhere;
            }

            .home-name {
                font-weight: bold;
            }

            .home-detail {
                font-size: calc(12px * var(--ui-font-scale, 1));
                line-height: 1.35;
            }

            .changed {
                color: var(--pmd-info);
            }

            .lib-game-btn.visit {
                flex: none;
                font-size: max(var(--ui-text-floor, 0px), calc(12px * var(--ui-font-scale, 1)));
                min-height: max(28px, calc(44 * var(--ui-real-px, 1px)));
                padding: 4px 10px;
            }
        `,
    ],
})
export class GuildHomesComponent {
    /** The Guild's emblem, which marks whose week it is. */
    readonly emblem = input.required<GuildEmblem>();

    protected readonly homes = inject(GuildHomesService);
    private readonly trans = inject(TranslationService);
    private readonly dialogRef = inject<DialogRef<void>>(DialogRef);
    private readonly crashReports = inject(CrashReportService);

    constructor() {
        void this.homes.load();
    }

    protected t(key: string, params?: Record<string, string | number>): string {
        const value = this.trans.instant(key, params);
        return typeof value === 'string' ? value : key;
    }

    protected visitName(player: PlayerCard): string {
        return this.t('story.player-card.visit-home.name', { name: player.alias });
    }

    protected visit(player: PlayerCard): void {
        this.dialogRef.close();
        this.homes.visit(player).catch(this.crashReports.reportRejection('GuildHomes.visit'));
    }
}
