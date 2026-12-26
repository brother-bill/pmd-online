import { ChangeDetectionStrategy, Component, ElementRef, Injector, afterNextRender, computed, effect, inject, output, untracked } from '@angular/core';
import { LibGameButtonDirective } from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';

import { CrashReportService } from '../../../../core/services/crash-report/crash-report.service';
import { GraphicsSettingsService } from '../../../../core/services/graphics/graphics-settings.service';
import { PokemonIconComponent } from '../../../../shared/components/pokemon-icon/pokemon-icon.component';
import { SpeciesArtCache } from '../../../../shared/components/species-art-note/species-art-cache';
import { PortraitLoaderService } from '../../../../shared/lib/portraits/portrait-loader.service';
import { ChatService } from '../../../multiplayer/services/chat.service';
import { PARTY_INVITE_OUTCOME_KEYS, PartyInviteService, type PartyInviteOutcome } from '../../../multiplayer/services/party-invite.service';
import { PartySessionService } from '../../../multiplayer/services/party-session.service';
import { isPlaceDrawn, pierDrawnCount } from '../../lib/pier/pier-places';
import { buildPierRows, type PierRow } from '../../lib/pier/pier-rows';
import { PierService } from '../../services/pier.service';

/**
 * What the pond's "Fishing now" panel lists (doc 108 §7): every other angler
 * on the shared pier, drawn on the lake or not, with their face, their name
 * and what they are doing, and for a stranger in the world Invite and Mute &
 * hide. It is how a keyboard, a pad or a screen reader reaches an angler, so
 * nothing on the pier needs a click on a small moving Pokémon.
 *
 * - **Screen readers**: a phase changing in a row is not read out, since the
 *   list is not a live region. The answer to an invite is, on its row. What
 *   a mute did is said by the panel's status line (`said`).
 * - **Focus**: a mute takes its row away, and so can an angler who leaves or
 *   joins your party while you are on their buttons. Focus then goes to the
 *   next row that has buttons, or to the panel's Close (`noRowLeft`).
 *
 * Built only while the panel is open, so nobody's portrait loads before.
 */
@Component({
    selector: 'app-pier-list',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [LibGameButtonDirective, PokemonIconComponent],
    host: { '(keydown.enter)': 'ignoreRepeat($event)' },
    template: `
        @if (undrawn(); as n) {
            <p class="line">{{ t(n === 1 ? 'story.fishing.ui.pier.moreOne' : 'story.fishing.ui.pier.more', { n }) }}</p>
        }
        @if (rows().length) {
            <ul class="rows" [attr.aria-label]="t('story.fishing.ui.pier.title')">
                @for (row of rows(); track row.arrival) {
                    <li class="row" [attr.data-arrival]="row.arrival">
                        <app-pokemon-icon class="face" [portraitUrl]="art.url(row.portrait) ?? undefined" />
                        <div class="who">
                            <span class="name">
                                {{ row.name }}
                                @if (row.shiny) {
                                    <span role="img" [attr.aria-label]="t('story.fishing.ui.shinyBadge')">✨</span>
                                }
                            </span>
                            <span class="doing">{{ t(row.doing.key, row.doing.params) }}</span>
                        </div>
                        @if (row.stranger) {
                            <div class="row-actions">
                                <!-- aria-disabled, not disabled, while an invite is out: a
                                     disabled button would drop the focus. The service
                                     ignores the second press. -->
                                <button
                                    type="button"
                                    libGameBtn variant="secondary" class="action invite pmd-hud-btn"
                                    [attr.aria-disabled]="outcomeOf(row) === 'pending' ? 'true' : null"
                                    [attr.aria-label]="t('story.zosma.invite.button-aria', { name: row.name })"
                                    (click)="invite(row)">
                                    {{ t('story.zosma.invite.button') }}
                                </button>
                                <button
                                    type="button"
                                    libGameBtn variant="secondary" class="action mute pmd-hud-btn"
                                    [attr.aria-label]="t('story.zosma.roster.mute-aria', { name: row.name })"
                                    (click)="mute(row)">
                                    {{ t('story.zosma.roster.mute') }}
                                </button>
                            </div>
                        }
                        <!-- In the row before there is an answer, so the answer is heard. -->
                        <p class="invite-status" role="status">{{ statusOf(row) }}</p>
                    </li>
                }
            </ul>
        } @else {
            <p class="line">{{ t('story.fishing.ui.pier.empty') }}</p>
        }
    `,
    styles: [
        `
            :host {
                display: block;
            }
            .line {
                margin: 0 0 6px;
                font-size: max(var(--ui-text-floor, 0px), calc(10px * var(--ui-font-scale, 1)));
                line-height: 1.35;
            }
            .rows {
                list-style: none;
                margin: 0;
                padding: 0;
            }
            .row {
                display: grid;
                grid-template-columns: 32px minmax(0, 1fr);
                column-gap: 8px;
                padding: 6px 2px;
                line-height: 1.35;
                border-bottom: 1px solid rgba(255, 255, 255, 0.08);
            }
            .face {
                width: 32px;
                height: 32px;
            }
            .who {
                display: flex;
                flex-direction: column;
                overflow-wrap: anywhere;
            }
            .name {
                font-size: max(var(--ui-text-floor, 0px), calc(11px * var(--ui-font-scale, 1)));
            }
            .doing {
                font-size: max(var(--ui-text-floor, 0px), calc(10px * var(--ui-font-scale, 1)));
                opacity: 0.9;
            }
            .row-actions {
                grid-column: 1 / -1;
                display: flex;
                flex-wrap: wrap;
                justify-content: flex-end;
                gap: 6px;
                margin-top: 4px;
            }
            /* 44 CSS px for touch, through the pane's zoom, as the bar's buttons. */
            .action {
                font-size: max(var(--ui-text-floor, 0px), calc(10px * var(--ui-font-scale, 1)));
                line-height: 1.35;
                padding: 4px 10px;
                min-width: calc(44px * var(--ui-dialog-zoom-inv, 1));
                min-height: calc(44px * var(--ui-dialog-zoom-inv, 1));
            }
            .invite[aria-disabled='true'] {
                opacity: 0.6;
            }
            .invite-status {
                grid-column: 1 / -1;
                margin: 0;
                font-size: max(var(--ui-text-floor, 0px), calc(10px * var(--ui-font-scale, 1)));
                color: var(--pmd-info);
            }
        `,
    ],
})
export class PierListComponent {
    private readonly pier = inject(PierService);
    private readonly session = inject(PartySessionService);
    private readonly chat = inject(ChatService);
    private readonly invites = inject(PartyInviteService);
    private readonly graphics = inject(GraphicsSettingsService);
    private readonly crashReports = inject(CrashReportService);
    private readonly trans = inject(TranslationService);
    private readonly injector = inject(Injector);
    private readonly host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;

    /** One line for the panel's status region. */
    readonly said = output<string>();
    /** The focused row went, and no row after it has buttons to go to. */
    readonly noRowLeft = output<void>();

    protected readonly rows = computed(() => buildPierRows(this.pier.anglers(), this.session.inWorld()));
    protected readonly art = new SpeciesArtCache(inject(PortraitLoaderService));

    /** How many of the rows the lake does not draw at this video setting (doc 108 §8). */
    protected readonly undrawn = computed(() => {
        const drawn = pierDrawnCount(this.graphics.settings(), this.graphics.preset());
        return this.pier.anglers().filter(angler => !isPlaceDrawn(angler.place, drawn)).length;
    });

    constructor() {
        effect(() => {
            const portraits = this.rows().map(row => row.portrait);
            untracked(() => void this.art.load(portraits));
        });
        // Runs before the rows are drawn again, so the focused button is
        // still there to ask which row it is in.
        effect(() => {
            this.rows();
            untracked(() => this.keepFocus());
        });
    }

    protected t(key: string, params?: object): string {
        return String(this.trans.instant(key, params));
    }

    protected outcomeOf(row: PierRow): PartyInviteOutcome | null {
        return (row.worldId && this.invites.outcomes().get(row.worldId)) || null;
    }

    protected statusOf(row: PierRow): string {
        const outcome = this.outcomeOf(row);
        return outcome ? this.t(PARTY_INVITE_OUTCOME_KEYS[outcome], { name: row.name }) : '';
    }

    protected invite(row: PierRow): void {
        if (!row.stranger || !row.worldId) return;
        this.invites.invite(row.worldId).catch(this.crashReports.reportRejection('PierList.invite'));
    }

    /** They leave the pier at once (`PierService`), so the panel says who went and where to undo it. */
    protected mute(row: PierRow): void {
        if (!row.stranger) return;
        this.chat.mute(row.name);
        this.said.emit(this.t('story.player-card.muted', { name: row.name }));
    }

    /** A held Enter repeats its click, and focus moves on after a mute: one long press would mute the whole list. */
    protected ignoreRepeat(event: Event): void {
        if ((event as KeyboardEvent).repeat) event.preventDefault();
    }

    /** If the next draw takes the focused button away, go to the same button on the next row that has one, or give up to Close. */
    private keepFocus(): void {
        const doc = this.host.ownerDocument;
        const button = doc.activeElement;
        if (!button || !this.host.contains(button)) return;
        const arrival = Number(button.closest<HTMLElement>('.row')?.dataset['arrival']);
        const which = button.classList.contains('mute') ? '.mute' : '.invite';
        afterNextRender(
            () => {
                if (button.isConnected) return;
                // The list is in arrival order, and nobody joins in the middle.
                const next = [...this.host.querySelectorAll<HTMLElement>('.row')]
                    .filter(row => Number(row.dataset['arrival']) >= arrival)
                    .map(row => row.querySelector<HTMLElement>(which))
                    .find(candidate => candidate !== null);
                if (next) next.focus();
                else this.noRowLeft.emit();
            },
            { injector: this.injector },
        );
    }
}
