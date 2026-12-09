import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { DialogRef } from '@angular/cdk/dialog';
import { TranslationService } from '@singularity/ngx-utils';
import {
    LibGameButtonDirective,
    LibGameMenuComponent,
    LibGameMenuRowDirective,
    type LibGameMenuOption,
    type LibGameMenuSelectEvent,
} from '@singularity/ngx-ui';

import { PmdDialogFrameComponent } from '../../../../../shared/components/dialog/pmd-dialog-frame/pmd-dialog-frame.component';
import type { PmdRosterEntry } from '../../../../../core/services/database/database.service';
import { SaveService } from '../../../../../core/services/save/save.service';
import { getItemDef } from '../../../../../shared/config/item-registry';
import { logLine, translateLine, type LogLine } from '../../../../../shared/lib/log-line/log-line';
import { MAX_LEVEL } from '../../../../../shared/types/pokemon';
import { juiceBarEffect } from '../../../../dungeon/services/stat-item-feed/stat-item-feed';
import {
    StatItemFeedService,
    type StatItemFeedOutcome,
} from '../../../../dungeon/services/stat-item-feed/stat-item-feed.service';
import { GummiQtyComponent } from '../../../../dungeon/ui/gummi-qty/gummi-qty.component';
import {
    SOURCE_KEYS,
    STAT_KEYS,
    feedLines,
    feedsByTheHandful,
    juiceBarPiles,
    juiceBarRows,
    pileEffect,
    type JuiceBarPile,
    type JuiceBarRow,
} from './juice-bar.model';

/**
 * Spinda's Café juice bar (owner 2026-12-09, #6030; option B: a row on the
 * café's title card for now): a vitamin, the Life Seed, a Joy Seed or a
 * Golden Seed the player holds, fed to a roster Pokémon outside a dungeon,
 * with exactly the dungeon's effect (`StatItemFeedService`).
 *
 * Two steps in one dialog, each one `lib-game-menu`:
 *
 * 1. **The items.** Every pile the bar can blend from (`juiceBarPiles`):
 *    the bag's loose copies, storage and storage's locked bin, each with its
 *    count, where it is kept and what one copy does.
 * 2. **Who drinks it.** The roster in the town picker's order
 *    (`rosterPickerOrder`), each row with the one fact that decides the
 *    pick: the stat's boost so far for a vitamin or the Life Seed, the level
 *    for a seed. A seed for a Pokémon already at Lv. 100 is REFUSED rather
 *    than disabled, so a press says why. A vitamin or Life Seed pile above
 *    one gets the Gummi feed's "how many" stepper (`GummiQtyComponent`).
 *    "Other items" goes back to step one.
 *
 * After a feed a live-region line says what rose, by how much, and every
 * move the seed's levels taught; the dialog stays open and reads the save
 * again. A Pokémon with four moves meets the dungeon's keep-4 prompt
 * (`MOVE_REPLACE_DIALOG`) over this one, opened by the service.
 *
 * Keyboard, pad and touch are the menu's and the frame's: arrows, Home/End
 * and typeahead, the d-pad and A, Enter and Space, a tap. B, Escape and the
 * frame's X close the dialog from either step. It closes with nothing.
 */
@Component({
    selector: 'app-juice-bar-dialog',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [PmdDialogFrameComponent, LibGameMenuComponent, LibGameMenuRowDirective, LibGameButtonDirective, GummiQtyComponent],
    template: `
        <app-pmd-dialog-frame [label]="title()">
            <h2 class="title" pmdDialogHeader>{{ title() }}</h2>
            @if (pile(); as chosen) {
            <p class="hint">{{ memberHint() }}</p>
            <p class="left">{{ leftLine() }}</p>
            @if (handful() && chosen.count > 1) {
            <app-gummi-qty class="qty" [max]="chosen.count" [(value)]="qty" />
            }
            <lib-game-menu
                class="members"
                [options]="memberOptions()"
                [(activeIndex)]="memberCursor"
                [ariaLabel]="title()"
                (selected)="onMember($event)"
                (back)="dialogRef.close()">
                <!-- The menu draws only a label: the template adds the row's
                     deciding fact under it (where a pile is kept and what it
                     does, or the stat so far, the level). The row's
                     aria-label already says both. -->
                <ng-template [libGameMenuRow]="memberOptions()" let-row>
                    <span class="row-text">
                        <span class="row-label">{{ row.label }}</span>
                        @if (row.description) {
                        <span class="row-fact">{{ row.description }}</span>
                        }
                    </span>
                </ng-template>
            </lib-game-menu>
            } @else {
            <p class="hint">{{ t('story.restaurant.juice_bar.hint.items') }}</p>
            <lib-game-menu
                class="items"
                [options]="itemOptions()"
                [(activeIndex)]="itemCursor"
                [ariaLabel]="t('story.restaurant.juice_bar.items')"
                (selected)="onItem($event)"
                (back)="dialogRef.close()">
                <!-- The menu draws only a label: the template adds the row's
                     deciding fact under it (where a pile is kept and what it
                     does, or the stat so far, the level). The row's
                     aria-label already says both. -->
                <ng-template [libGameMenuRow]="itemOptions()" let-row>
                    <span class="row-text">
                        <span class="row-label">{{ row.label }}</span>
                        @if (row.description) {
                        <span class="row-fact">{{ row.description }}</span>
                        }
                    </span>
                </ng-template>
            </lib-game-menu>
            }
            <!-- The live line sits in the footer so a feed's result is on screen
                 however far down the roster the cursor is; the region is always
                 there, so a screen reader hears the first line too. -->
            <div class="actions" pmdDialogFooter>
                <p class="notice" role="status" aria-live="polite" aria-atomic="true">{{ notice() }}</p>
                @if (pile()) {
                <button type="button" libGameBtn variant="secondary" class="other" (click)="backToItems()">
                    {{ t('story.restaurant.juice_bar.other') }}
                </button>
                }
            </div>
        </app-pmd-dialog-frame>
    `,
    styles: [
        `
            app-pmd-dialog-frame {
                width: 520px;
                max-height: calc(78dvh * var(--ui-dialog-zoom-inv, 0.3333));
            }

            .title {
                margin: 0 0 2px;
                font-size: calc(18px * var(--ui-font-scale, 1));
            }

            .hint,
            .left {
                margin: 0 0 6px;
                font-size: max(var(--ui-text-floor, 0px), calc(11px * var(--ui-font-scale, 1)));
                line-height: 1.4;
                opacity: 0.8;
            }

            .left {
                margin-bottom: 10px;
            }

            .qty {
                display: block;
                margin: 0 0 10px;
                font-size: max(var(--ui-text-floor, 0px), calc(12px * var(--ui-font-scale, 1)));
            }

            .row-text {
                display: flex;
                flex-direction: column;
                gap: 2px;
                min-width: 0;
            }

            .row-fact {
                font-size: max(var(--ui-text-floor, 0px), calc(11px * var(--ui-font-scale, 1)));
                line-height: 1.3;
                opacity: 0.8;
            }

            .actions {
                display: flex;
                align-items: center;
                gap: 12px;
            }

            .notice {
                flex: 1 1 auto;
                margin: 0;
                font-size: max(var(--ui-text-floor, 0px), calc(11px * var(--ui-font-scale, 1)));
                line-height: 1.4;
                color: var(--pmd-gold);
            }

            .other {
                flex: none;
                min-height: 44px;
            }
        `,
    ],
})
export class JuiceBarDialogComponent {
    protected readonly dialogRef = inject<DialogRef<void>>(DialogRef);
    private readonly save = inject(SaveService);
    private readonly feeder = inject(StatItemFeedService);
    private readonly trans = inject(TranslationService);

    private readonly piles = signal<JuiceBarPile[]>([]);
    private readonly roster = signal<PmdRosterEntry[]>([]);
    /** The pile being fed from (step two), or null on the item list. Its count follows each re-read. */
    protected readonly pile = signal<JuiceBarPile | null>(null);
    protected readonly notice = signal('');
    protected readonly itemCursor = signal(0);
    protected readonly memberCursor = signal(0);
    /** Copies a press feeds (the stepper's); always 1 for a seed. */
    protected readonly qty = signal(1);
    /** A feed is several awaits long (a keep-4 prompt among them); a second press inside it is dropped. */
    private busy = false;

    /** The first read of the bag, storage and roster; a spec awaits it. */
    readonly loaded: Promise<void>;

    constructor() {
        this.loaded = this.reload();
    }

    protected t(key: string, params?: Record<string, string | number>): string {
        return String(this.trans.instant(key, params));
    }

    private line(line: LogLine): string {
        return translateLine(line, (key, params) => this.t(key, params));
    }

    protected readonly title = computed(() => {
        const pile = this.pile();
        return pile
            ? this.t('story.restaurant.juice_bar.title.member', { item: itemName(pile.itemId) })
            : this.t('story.restaurant.juice_bar.title.items');
    });

    /** Vitamins and the Life Seed go by the handful; a seed is one at a time. */
    protected readonly handful = computed(() => {
        const pile = this.pile();
        return pile !== null && feedsByTheHandful(pile.itemId);
    });

    protected readonly memberHint = computed(() => {
        const effect = juiceBarEffect(this.pile()?.itemId ?? '');
        if (effect?.kind === 'permanent-stat') {
            return this.t('story.restaurant.juice_bar.hint.stat', { stat: this.t(STAT_KEYS[effect.stat]) });
        }
        return this.t('story.restaurant.juice_bar.hint.level', { max: MAX_LEVEL });
    });

    protected readonly leftLine = computed(() => {
        const pile = this.pile();
        if (!pile) return '';
        return this.t('story.restaurant.juice_bar.left', { count: pile.count, source: this.t(SOURCE_KEYS[pile.source]) });
    });

    protected readonly itemOptions = computed<LibGameMenuOption<number>[]>(() => {
        const piles = this.piles();
        if (piles.length === 0) {
            return [{ label: this.t('story.restaurant.juice_bar.empty'), value: -1, disabled: true }];
        }
        return piles.map((pile, index) => {
            const label = this.t('story.restaurant.juice_bar.pile', { item: itemName(pile.itemId), count: pile.count });
            const effect = pileEffect(pile.itemId);
            const description = this.t('story.restaurant.juice_bar.pileDetail', {
                source: this.t(SOURCE_KEYS[pile.source]),
                effect: effect ? this.line(effect) : '',
            });
            return { label, description, ariaLabel: `${label}, ${description}`, value: index };
        });
    });

    private readonly rows = computed<JuiceBarRow[]>(() => {
        const pile = this.pile();
        return pile ? juiceBarRows(pile.itemId, this.roster()) : [];
    });

    protected readonly memberOptions = computed<LibGameMenuOption<string>[]>(() => {
        const rows = this.rows();
        if (rows.length === 0) {
            return [{ label: this.t('story.restaurant.juice_bar.noRoster'), value: '', disabled: true }];
        }
        const empty = (this.pile()?.count ?? 0) === 0;
        return rows.map(row => {
            const marks = [
                row.isLeader ? this.t('story.restaurant.juice_bar.you') : '',
                row.inParty && !row.isLeader ? this.t('story.restaurant.juice_bar.party') : '',
            ].filter(Boolean);
            const label = [`${row.name}  ${this.t('story.restaurant.juice_bar.level', { level: row.level })}`, ...marks].join(' ');
            const fact = this.line(row.fact);
            return { label, description: fact, ariaLabel: `${label}, ${fact}`, value: row.id, disabled: empty, refused: row.refused };
        });
    });

    /** The stepper's count, held to the pile: a feed never asks for more than is left. */
    private readonly feedQty = computed(() =>
        this.handful() ? Math.max(1, Math.min(this.qty(), this.pile()?.count ?? 1)) : 1,
    );

    private async reload(): Promise<void> {
        const [bag, storage, roster] = await Promise.all([this.save.getBag(), this.save.getStorage(), this.save.getRoster()]);
        const piles = juiceBarPiles(bag, storage);
        this.piles.set(piles);
        this.roster.set(roster);
        const chosen = this.pile();
        if (chosen) {
            // The same pile, re-counted; gone from the list means none left there.
            const fresh = piles.find(pile => pile.itemId === chosen.itemId && pile.source === chosen.source);
            this.pile.set({ ...chosen, count: fresh?.count ?? 0 });
        }
        this.itemCursor.update(cursor => Math.min(cursor, Math.max(0, piles.length - 1)));
    }

    protected onItem(event: LibGameMenuSelectEvent<number>): void {
        if (event.option.disabled) return;
        const pile = this.piles()[event.option.value ?? -1];
        if (pile) this.choose(pile);
    }

    /** Step two for this pile. */
    choose(pile: JuiceBarPile): void {
        this.pile.set(pile);
        this.qty.set(1);
        this.memberCursor.set(0);
        this.notice.set('');
    }

    /** Back to the item list (the "Other items" button). */
    protected backToItems(): void {
        const chosen = this.pile();
        this.pile.set(null);
        // The cursor goes back to the pile just fed from, when it is still there.
        const index = chosen
            ? this.piles().findIndex(pile => pile.itemId === chosen.itemId && pile.source === chosen.source)
            : -1;
        if (index >= 0) this.itemCursor.set(index);
    }

    protected onMember(event: LibGameMenuSelectEvent<string>): void {
        const id = event.option.value ?? '';
        if (event.option.disabled || !id) return;
        const row = this.rows().find(candidate => candidate.id === id);
        const pile = this.pile();
        if (!row || !pile) return;
        if (event.option.refused) {
            // Only a seed at Lv. 100 is refused: say so, spend nothing.
            this.notice.set(
                this.t('story.restaurant.juice_bar.refused.levelMax', { name: row.name, item: itemName(pile.itemId), max: MAX_LEVEL }),
            );
            return;
        }
        void this.feedTo(id);
    }

    /** Feed the chosen pile to this member, say what happened, and read everything again. */
    async feedTo(memberId: string): Promise<StatItemFeedOutcome | undefined> {
        const pile = this.pile();
        if (this.busy || !pile) return undefined;
        this.busy = true;
        try {
            // Named before the feed: a refusal for a member gone meanwhile still says who.
            const who = rowName(this.rows(), memberId);
            const qty = this.feedQty();
            const outcome = await this.feeder.feed(
                memberId,
                pile.itemId,
                pile.source,
                feedsByTheHandful(pile.itemId) ? { qty } : {},
            );
            await this.reload();
            const left = this.pile()?.count ?? 0;
            // A smaller pile holds the stepper to what is left.
            if (this.qty() > left) this.qty.set(Math.max(1, left));
            const item = itemName(pile.itemId);
            const lines = feedLines(outcome, item, who);
            if (outcome.kind !== 'refused' && left === 0) {
                lines.push(logLine('story.restaurant.juice_bar.lastOne', { item, source: logLine(SOURCE_KEYS[pile.source]) }));
            }
            this.notice.set(lines.map(line => this.line(line)).join(' '));
            return outcome;
        } finally {
            this.busy = false;
        }
    }
}

function itemName(itemId: string): string {
    return getItemDef(itemId)?.name ?? itemId;
}

function rowName(rows: readonly JuiceBarRow[], id: string): string {
    return rows.find(row => row.id === id)?.name ?? '';
}
