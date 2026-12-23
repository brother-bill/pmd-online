import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { DIALOG_DATA } from '@angular/cdk/dialog';
import { TranslationService } from '@singularity/ngx-utils';
import { PmdDialogFrameComponent } from '../../../../../shared/components/dialog/pmd-dialog-frame/pmd-dialog-frame.component';
import { ItemMentionComponent } from '../../../../../shared/components/item-icon/item-mention.component';
import { itemNameText } from '../../../../../shared/lib/items/item-name';
import { itemSentence, type ItemSentence } from '../../../../../shared/lib/items/item-sentence';
import type { ExpeditionResultsData } from '../expedition-results-dialog/expedition-results-dialog.component';

export interface DojoResultsData {
    boutId: string;
    /** Belt the bout awards (held or not). */
    belt: string;
    ruleset: string;
    won: boolean;
    /** Open mat (no level sync): the bout was off the record and paid nothing. */
    unrestricted?: boolean;
    ticketsEarned: number;
    /** Tickets the daily cap withheld — shown, never silently dropped. */
    ticketsCapped: number;
    /** Belt actually awarded by THIS win, or null. */
    beltEarned: string | null;
    firstClear: boolean;
    firstClearItem?: { itemId: string; qty: number };
    party?: ExpeditionResultsData['party'];
}

/**
 * Bout results — the expedition-results pattern, minus everything a dojo
 * does not pay. Opened in the DUNGEON scene before the hub transition, for
 * the same reason expedition results are: so it never races the hub's own
 * dialog queue.
 *
 * WCAG 2.2 AA: the outcome is announced in a live region rather than only
 * drawn, the belt is named in text (never carried by its swatch colour
 * alone), and the single action is a real focusable button.
 */
@Component({
    selector: 'app-dojo-results-dialog',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [PmdDialogFrameComponent, ItemMentionComponent],
    template: `
        <app-pmd-dialog-frame
            [label]="t('story.dojo.results.title')"
            [title]="heading()"
            [subtitle]="t('story.dojo.results.subtitle')">
            <p class="announce" role="status" aria-live="polite">{{ announcement() }}</p>
            <ul class="lines">
                @if (data.beltEarned) {
                <li>🥋 {{ t('story.dojo.results.belt', { belt: beltName(data.beltEarned) }) }}</li>
                }
                @if (data.firstClearItem; as item) {
                @let line = itemLine('story.dojo.results.prize', item.qty);
                <li>🎁 {{ line.before }}<app-item-mention [itemId]="item.itemId">{{ itemName(item.itemId) }}{{ line.after }}</app-item-mention></li>
                }
                @if (data.ticketsEarned > 0) {
                <li>🎟️ {{ t('story.dojo.results.tickets', { count: data.ticketsEarned }) }}</li>
                }
                @if (data.ticketsCapped > 0) {
                <li class="muted">
                    🎟️ {{ t('story.dojo.results.tickets-capped', { count: data.ticketsCapped }) }}
                </li>
                }
                @if (data.unrestricted) {
                <!-- Said on the way OUT as well as on the way in: a win with
                     no sync pays nothing, and the player should not have to
                     infer that from an empty prize list. -->
                <li class="muted">{{ t('story.dojo.results.open-mat') }}</li>
                }
                <li class="muted">{{ t('story.dojo.results.no-writes') }}</li>
            </ul>
            @if (data.party && data.party.length > 0) {
            <div class="party">
                <h3 class="party-title">{{ t('story.dojo.results.team') }}</h3>
                @for (member of data.party; track member.species) {
                <div class="member">
                    <span class="member-name">
                        {{ member.name ?? member.species }} <small>{{ t('common_units.level', { level: member.level }) }}</small>
                        <small class="member-hp">{{ t('common_units.hp', { hp: member.hp, max: member.maxHp }) }}</small>
                    </span>
                </div>
                }
            </div>
            }
        </app-pmd-dialog-frame>
    `,
    styles: [
        `
            app-pmd-dialog-frame {
                width: 380px;
            }

            .announce {
                margin: 0 0 10px;
                font-size: calc(12px * var(--ui-font-scale, 1));
                color: var(--pmd-info);
            }

            .lines {
                list-style: none;
                margin: 0 0 10px;
                padding: 0;
                display: flex;
                flex-direction: column;
                gap: 5px;
                font-size: calc(12px * var(--ui-font-scale, 1));
            }

            .muted {
                opacity: 0.7;
            }

            .party {
                margin-top: 8px;
                border-top: 1px solid rgba(255, 255, 255, 0.25);
                padding-top: 8px;
            }

            .party-title {
                margin: 0 0 6px;
                font-size: 13px;
                opacity: 0.85;
            }

            .member {
                padding: 3px 0;
                font-size: 12px;
            }

            .member-hp {
                opacity: 0.7;
                margin-left: 6px;
            }
        `,
    ],
})
export class DojoResultsDialogComponent {
    protected readonly data = inject<DojoResultsData>(DIALOG_DATA);
    private readonly trans = inject(TranslationService);

    protected t(key: string, params?: Record<string, string | number>): string {
        const value = this.trans.instant(key, params);
        return typeof value === 'string' ? value : key;
    }

    protected heading(): string {
        return this.t(this.data.won ? 'story.dojo.results.won' : 'story.dojo.results.lost');
    }

    /**
     * The one line a screen reader must get: won or lost, plus the belt if
     * one changed hands. Everything below it is detail.
     */
    protected announcement(): string {
        if (!this.data.won) return this.t('story.dojo.results.lost-body');
        return this.data.beltEarned
            ? this.t('story.dojo.results.won-belt-body', {
                  belt: this.beltName(this.data.beltEarned),
              })
            : this.t('story.dojo.results.won-body');
    }

    protected beltName(belt: string): string {
        return this.t(`story.dojo.belt.${belt}`);
    }

    /** A one-item line, cut around the item so its icon sits beside its name. */
    protected itemLine(key: string, qty: number): ItemSentence {
        return itemSentence(key, { qty }, (k, params) => this.t(k, params));
    }

    protected itemName(itemId: string): string {
        return itemNameText(itemId, (key, params) => this.t(key, params));
    }
}
