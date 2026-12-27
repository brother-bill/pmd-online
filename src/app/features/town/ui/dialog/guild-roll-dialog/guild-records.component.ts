import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { LibIconComponent, type LibIconName } from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';
import type { GuildCard } from '@singularity/pmd-contracts';
import { PLAYER_BADGE_VIEWS, type PlayerBadgeView } from '../../../../../shared/lib/player-badges/player-badges';
import { GuildSectionComponent } from './guild-section.component';

/** One record: its words, its number, and the icon and color that go with them. */
interface RecordTile { readonly key: string; readonly count: number; readonly icon: LibIconName; readonly tint: string }

/** The badge tiles' colors in turn: the emblem swatches that hold 3:1 on the panel (WCAG 1.4.11). */
const BADGE_TINTS = ['var(--pmd-emblem-sky)', 'var(--pmd-emblem-meadow)', 'var(--pmd-emblem-rose)', 'var(--pmd-emblem-gold)'] as const;

/** A Guild's records on its card: a tile each, the number largest, its icon and words with it. */
@Component({
    selector: 'app-guild-records',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [LibIconComponent, GuildSectionComponent],
    template: `
        <app-guild-section icon="menu_book" [heading]="t('story.guild_roll.card.facts')">
            <dl class="facts">
                @for (tile of tiles(); track tile.key) {
                <div class="fact" [style.--tint]="tile.tint">
                    <dt><lib-icon class="fact-icon" [name]="tile.icon" /><span>{{ t(tile.key) }}</span></dt>
                    <dd>{{ tile.count }}</dd>
                </div>
                }
            </dl>
            <p class="note rescues-note">{{ t('story.guild_roll.card.rescues-note') }}</p>
        </app-guild-section>
    `,
    styles: [
        `
            .facts {
                display: grid;
                grid-template-columns: repeat(auto-fit, minmax(min(100%, 128px), 1fr));
                gap: 6px;
                margin: 0;
            }

            /* The number is read after its name, and stands over the end of it. */
            .fact {
                display: flex;
                align-items: center;
                justify-content: space-between;
                gap: 8px;
                padding: 6px 10px 6px 8px;
                border-left: 3px solid var(--tint);
                border-radius: 4px;
                background: rgba(255, 255, 255, 0.07);
            }

            .fact dt {
                display: flex;
                align-items: center;
                gap: 6px;
                min-width: 0;
                font-size: calc(12px * var(--ui-font-scale, 1));
                line-height: 1.25;
                overflow-wrap: anywhere;
            }

            .fact-icon {
                flex: none;
                font-size: calc(20px * var(--ui-font-scale, 1));
                color: var(--tint);
            }

            .fact dd {
                margin: 0;
                font-size: calc(20px * var(--ui-font-scale, 1));
                line-height: 1.2;
            }

            .note {
                margin: 0;
                font-size: calc(12px * var(--ui-font-scale, 1));
                line-height: 1.4;
                color: var(--pmd-info);
            }
        `,
    ],
})
export class GuildRecordsComponent {
    readonly guild = input.required<GuildCard>();

    private readonly trans = inject(TranslationService);

    protected readonly tiles = computed<readonly RecordTile[]>(() => {
        const { stats } = this.guild();
        // A badge this build does not know (added after it) is left out, as a player card leaves it out.
        const views: Readonly<Record<string, PlayerBadgeView | undefined>> = PLAYER_BADGE_VIEWS;
        const badges = stats.membersByBadge.flatMap(row => {
            const view = views[row.badge];
            return view ? [{ key: view.nameKey, count: row.count, icon: view.icon }] : [];
        });
        return [
            { key: 'story.guild_roll.card.rescues', count: stats.confirmedRescues, icon: 'check_circle', tint: 'var(--pmd-emblem-rose)' },
            { key: 'story.guild_roll.card.raids', count: stats.raidClaims, icon: 'redeem', tint: 'var(--pmd-emblem-gold)' },
            ...badges.map((badge, i) => ({ ...badge, tint: BADGE_TINTS[i % BADGE_TINTS.length]! })),
        ];
    });

    protected t(key: string): string {
        const value = this.trans.instant(key);
        return typeof value === 'string' ? value : key;
    }
}
