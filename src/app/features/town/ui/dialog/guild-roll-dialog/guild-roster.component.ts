import { ChangeDetectionStrategy, Component, computed, inject, input, output, signal, viewChild } from '@angular/core';
import { LibGameButtonDirective, LibIconComponent, type LibIconName } from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';
import { GUILD_LAST_ONLINE, type GuildCard, type GuildMember, type GuildRole, type WorldGuildPlace } from '@singularity/pmd-contracts';
import { PmdAuthService } from '../../../../../core/services/auth/pmd-auth.service';
import { HudIconComponent } from '../../../../../shared/components/hud-icon/hud-icon.component';
import { PmdRowMenuComponent, type PmdRowMenuItem } from '../../../../../shared/components/menu/pmd-row-menu/pmd-row-menu.component';
import { RankBadgeComponent } from '../../../../../shared/components/rank-badge/rank-badge.component';
import { rankBadgeView } from '../../../../../shared/config/rank.config';
import { agoText } from '../../../lib/guild-last-online/guild-last-online';
import type { GuildmateStatus } from '../../../lib/guild-last-online/guildmate-status';
import { GUILD_ROLE_KEYS, canDemote, canPromote, canRemove } from '../../../services/guild-roll/guild-roll.model';
import { GuildFaceComponent } from './guild-face.component';
import { GuildSectionComponent } from './guild-section.component';

/** What a leader or an officer can do to a member. */
export type GuildMemberAction = 'promote' | 'demote' | 'remove';

/** The words for where a guildmate is (the relay's `guildAround`). */
const PLACE_KEYS: Readonly<Record<WorldGuildPlace, string>> = {
    square: 'story.guild_roll.card.around.square',
    town: 'story.guild_roll.card.around.town',
    out: 'story.guild_roll.card.around.out',
    around: 'story.guild_roll.card.around.around',
};

/**
 * A Guild's members, one row each in one set of columns: portrait, name,
 * rank, team, where they are or when they were last online, and the actions the player's own role allows,
 * behind one button (`PmdRowMenuComponent`). The columns are the list's own
 * (a subgrid), so every row's line up whoever is looking.
 *
 * Where the list is too narrow for six columns, a phone upright, a row is a
 * small card: the portrait at the left, name and rank on the first line,
 * team and last online under it, the button at the right.
 *
 * No meaning rests on a color: a rank is an icon and its word, somebody
 * around or online recently a filled dot and its words, any other time a clock.
 */
@Component({
    selector: 'app-guild-roster',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [
        GuildFaceComponent, GuildSectionComponent, HudIconComponent, LibGameButtonDirective, LibIconComponent, PmdRowMenuComponent, RankBadgeComponent,
    ],
    template: `
        <app-guild-section icon="group" [heading]="t('story.guild_roll.card.roster')">
            <ul class="roster">
                @for (row of rows(); track row.member.player.userId) {
                <li class="member" [attr.data-role]="row.member.role">
                    <app-guild-face class="member-face" [player]="row.member.player" [emblem]="guild().emblem" />
                    <span class="member-name">{{ row.member.player.alias }}</span>
                    <span class="member-role">
                        @if (row.member.role === 'leader') {
                        <app-hud-icon name="crown" />
                        } @else {
                        <lib-icon [name]="roleIcons[row.member.role]" />
                        }
                        {{ t(roleKeys[row.member.role]) }}
                    </span>
                    @if (row.member.player.teamName; as team) {
                    <span class="member-team">
                        <app-rank-badge class="team-rank" [rank]="row.rank" />
                        <span>{{ t('story.guild_roll.card.team', { team }) }}</span>
                    </span>
                    }
                    @if (row.seen; as seen) {
                    <span class="member-seen" [class.recent]="row.recent">
                        @if (row.recent) {
                        <span class="dot" aria-hidden="true"></span>
                        } @else {
                        <lib-icon name="schedule" />
                        }
                        <span>{{ seen }}</span>
                    </span>
                    }
                    @if (row.items.length > 0) {
                    <button #trigger type="button" libGameBtn variant="secondary" class="member-menu" aria-haspopup="menu"
                        [attr.aria-label]="t('story.guild_roll.card.actions', { player: row.member.player.alias })"
                        [attr.aria-expanded]="menuOpen() && menuFor()?.member === row.member"
                        (click)="openMenu(row, trigger)">
                        <app-hud-icon name="menu" />
                    </button>
                    }
                </li>
                }
            </ul>
        </app-guild-section>
        <app-pmd-row-menu
            [items]="menuFor()?.items ?? []"
            [heading]="menuFor()?.member?.player?.alias ?? ''"
            (chosen)="choose($event)"
            (closed)="menuOpen.set(false)" />
    `,
    styles: [
        `
            :host {
                display: block;
                container: guild-roster / inline-size;
            }

            /* The names take what the longest needs, up to a third; the teams have the rest. */
            .roster {
                display: grid;
                grid-template-columns: max-content fit-content(34%) max-content minmax(0, 1fr) max-content calc(var(--member-menu) + 6px);
                gap: 4px 8px;
                margin: 0;
                padding: 0;
                list-style: none;
                --member-menu: max(30px, calc(44 * var(--ui-real-px, 1px)));
            }

            .member {
                display: grid;
                grid-column: 1 / -1;
                grid-template-columns: subgrid;
                grid-template-areas: 'face name role team seen menu';
                align-items: center;
                padding: 4px 6px;
                border-radius: 6px;
                background: linear-gradient(90deg, color-mix(in srgb, var(--role) 22%, transparent), transparent 45%) rgba(255, 255, 255, 0.05);
                font-size: calc(12px * var(--ui-font-scale, 1));
                line-height: 1.35;
                --role: rgba(168, 192, 255, 0.6);
                --guild-face-frame: var(--role);
            }

            .member:nth-child(even) {
                background-color: rgba(255, 255, 255, 0.09);
            }

            .member[data-role='leader'] {
                --role: var(--pmd-gold);
            }

            .member[data-role='officer'] {
                --role: var(--pmd-info);
            }

            .member-face {
                grid-area: face;
            }

            .member-name {
                grid-area: name;
                min-width: 0;
                font-size: calc(14px * var(--ui-font-scale, 1));
                line-height: 1.25;
                overflow-wrap: anywhere;
            }

            .member-role,
            .member-team,
            .member-seen {
                display: flex;
                align-items: center;
                gap: 5px;
                min-width: 0;
            }

            .member-role {
                grid-area: role;
                justify-self: start;
                padding: 2px 8px 2px 6px;
                border-radius: 999px;
                background: color-mix(in srgb, var(--role) 20%, transparent);
                color: var(--role);
            }

            .member[data-role='member'] .member-role {
                color: inherit;
            }

            /* One size for every sign, and one box, so the words after them line up. */
            .member-role app-hud-icon,
            .member-role lib-icon,
            .member-seen lib-icon {
                --hud-icon-size: 1.2em;
                flex: none;
                font-size: inherit;
                width: 1.2em;
                height: 1.2em;
            }

            .member-team {
                grid-area: team;
                overflow-wrap: anywhere;
            }

            .team-rank {
                flex: none;
                font-size: calc(16px * var(--ui-font-scale, 1));
            }

            /* Never inside a word: Japanese breaks at its space too. */
            .member-seen {
                grid-area: seen;
                word-break: keep-all;
            }

            .member-seen.recent {
                color: var(--pmd-ok);
            }

            /* As wide as the clock beside the other times, so the words line up. */
            .dot {
                flex: none;
                box-sizing: border-box;
                width: 1.2em;
                height: 1.2em;
                border: 0.25em solid transparent;
                border-radius: 50%;
                background: currentColor;
                background-clip: padding-box;
            }

            .member-menu {
                grid-area: menu;
                display: flex;
                align-items: center;
                justify-content: center;
                width: var(--member-menu);
                height: var(--member-menu);
                padding: var(--lib-game-ring-clearance);
                font-size: calc(14px * var(--ui-font-scale, 1));
            }

            @container guild-roster (max-width: 460px) {
                .roster {
                    grid-template-columns: max-content minmax(0, 1fr) max-content calc(var(--member-menu) + 6px);
                }

                .member {
                    grid-template-areas:
                        'face name role menu'
                        'face team team menu'
                        'face seen seen menu';
                    row-gap: 2px;
                    padding: 6px;
                }

                /* Under the team's badge, which is wider: the two signs share a middle, and the words a start. */
                .member-seen :is(.dot, lib-icon) {
                    margin-inline: calc(2px * var(--ui-font-scale, 1));
                }
            }
        `,
    ],
})
export class GuildRosterComponent {
    readonly guild = input.required<GuildCard>();
    /** The player's role in this Guild; null in any other, whose rows have no actions. */
    readonly role = input<GuildRole | null>(null);
    /** Who is around, else when they were last online, by account id; empty where neither is known. */
    readonly status = input<ReadonlyMap<number, GuildmateStatus>>(new Map());
    readonly acted = output<{ action: GuildMemberAction; member: GuildMember }>();

    private readonly trans = inject(TranslationService);
    private readonly auth = inject(PmdAuthService);
    private readonly menu = viewChild.required(PmdRowMenuComponent);

    protected readonly roleKeys = GUILD_ROLE_KEYS;
    protected readonly roleIcons: Readonly<Record<Exclude<GuildRole, 'leader'>, LibIconName>> = { officer: 'star', member: 'person' };

    protected readonly rows = computed(() => this.guild().members.map(member => {
        const seen = this.status().get(member.player.userId);
        return {
            member,
            rank: rankBadgeView(member.player.rankTier),
            recent: seen?.kind === 'here' || seen?.kind === 'recent',
            seen: seen ? this.seenText(seen) : null,
            items: this.itemsFor(member),
        };
    }));
    /** The row whose menu was opened last: still its row when the menu has closed and says what was chosen. */
    protected readonly menuFor = signal<{ member: GuildMember; items: readonly PmdRowMenuItem[] } | null>(null);
    protected readonly menuOpen = signal(false);

    protected t(key: string, params?: Record<string, string | number>): string {
        const value = this.trans.instant(key, params);
        return typeof value === 'string' ? value : key;
    }

    protected openMenu(row: { member: GuildMember; items: readonly PmdRowMenuItem[] }, trigger: HTMLElement): void {
        this.menuFor.set(row);
        this.menuOpen.set(true);
        this.menu().openAt(trigger);
    }

    protected choose(action: string): void {
        const member = this.menuFor()?.member;
        if (member) this.acted.emit({ action: action as GuildMemberAction, member });
    }

    private itemsFor(member: GuildMember): PmdRowMenuItem[] {
        const role = this.role();
        const self = member.player.userId === this.auth.user()?.id;
        return [
            ...(canPromote(role, member.role, self)
                ? [{ id: 'promote', label: this.t(member.role === 'officer' ? 'story.guild_roll.card.make-leader' : 'story.guild_roll.card.make-officer') }]
                : []),
            ...(canDemote(role, member.role, self) ? [{ id: 'demote', label: this.t('story.guild_roll.card.make-member') }] : []),
            ...(canRemove(role, member.role, self) ? [{ id: 'remove', label: this.t('story.guild_roll.card.remove') }] : []),
        ];
    }

    private seenText(seen: GuildmateStatus): string {
        switch (seen.kind) {
            case 'here':
                return this.t(PLACE_KEYS[seen.place]);
            case 'week':
                return this.t('story.guild_roll.card.played-this-week');
            case 'recent':
                return this.t('story.guild_roll.card.online-recently');
            case 'ago':
                return this.t('story.guild_roll.card.last-online', { when: agoText(seen.value, seen.unit, this.trans.getCurrentLang() || 'en') });
            case 'over-kept':
                return this.t('story.guild_roll.card.last-online-over', { days: GUILD_LAST_ONLINE.keptDays });
            case 'while':
                return this.t('story.guild_roll.card.last-online-while');
        }
    }
}
