import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { DialogRef } from '@angular/cdk/dialog';
import { Tab, TabContent, TabList, TabPanel, Tabs } from '@angular/aria/tabs';
import { TranslationService } from '@singularity/ngx-utils';
import { PmdDialogFrameComponent } from '../pmd-dialog-frame/pmd-dialog-frame.component';
import { DialogService } from '../../../../core/services/dialog/dialog.service';
import { CasinoTableComponent } from './casino-table.component';
import { DailyDigComponent } from './daily-dig.component';

/** The three things Meowth's counter actually offers. */
const GAMES = ['blackjack', 'coin', 'dig'] as const;
type CasinoGame = (typeof GAMES)[number];

/**
 * Meowth's casino on the Play Yard — one counter, three games, one tab each
 * (doc 34 §Tabs).
 *
 * ## Why tabs, 2026-09-20
 *
 * The owner's complaint was structural, not cosmetic: "the gambling dialog
 * is cluttered and hard to reason about. Blackjack should be a different tab
 * than coin toss". What was here before was worse than crowded — it was
 * three surfaces wearing each other's clothes:
 *
 * - this dialog held blackjack AND a button that CLOSED itself to open a
 *   second dialog, so reaching the coin toss meant losing the casino;
 * - that second dialog held the paid coin toss and, under the same heading,
 *   a FREE daily coin toss — two different coins, one panel, the same art
 *   and nearly the same words;
 * - and the daily's rules (server-owned outcome, one a day) were invisible
 *   next to a paid wager that had none of them.
 *
 * Now each game owns the whole body, reached without closing anything, and
 * the duplicate coin is gone: the 50/50 wager is the only coin toss, and the
 * daily is the ten-second Daily Dig (`DailyDigComponent`).
 *
 * The greeting paragraph went with them. Head and foot are capped at 30dvh
 * each (see `dialog-chrome-budget.spec.ts`), so every line in the header is
 * a line the game underneath does not get — measured at 45 authored px, on
 * a landscape phone where the body is 124. What it said ("bet carried Poké,
 * your bank savings stay safe") is in each table's own rules disclosure,
 * which is where a player looks for it.
 *
 * ## The tabs are `@angular/aria`'s, not a role attribute
 *
 * `ngTabs`/`ngTabList`/`ngTab`/`ngTabPanel` own the roles, the roving
 * tabindex, `aria-selected`, the panel wiring and Left/Right — the same way
 * the residents dialog and the register do it. Nothing here claims a role it
 * does not implement (this app has form on that: the story choice list once
 * declared `role="listbox"` with neither a roving tabindex nor arrow keys).
 * Up/Down is handed back to `DialogService.walkFocus` so a controller can
 * leave the strip, which is what `data-pmd-arrow-owner` opts into.
 *
 * `preserveContent` is deliberately LEFT OFF (its default, false): the Dig
 * runs a `requestAnimationFrame` clock, and a hidden-but-alive panel would
 * keep a ten-second round running in a tab nobody is looking at.
 */
@Component({
    selector: 'app-casino-dialog',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [
        PmdDialogFrameComponent,
        CasinoTableComponent,
        DailyDigComponent,
        Tabs,
        TabList,
        Tab,
        TabPanel,
        TabContent,
    ],
    template: `
        <app-pmd-dialog-frame ngTabs [label]="t('title')">
            <h2 class="title" pmdDialogHeader>{{ t('title') }}</h2>

            <!-- Arrow ownership is Aria's along the strip; Up/Down is handed
                 back to the dialog walk so a pad can leave it. -->
            <div
                class="tabs"
                ngTabList
                pmdDialogHeader
                data-pmd-arrow-owner
                [selectedTab]="game()"
                (selectedTabChange)="selectGame($event)"
                [attr.aria-label]="t('tabs')"
                (keydown)="onTabKeydown($event)">
                @for (tab of games; track tab) {
                <!-- Gamepad confirm dispatches click without a pointerdown. -->
                <button
                    type="button"
                    ngTab
                    [value]="tab"
                    #tabControl="ngTab"
                    class="pmd-button tab"
                    (click)="tabControl.open()">
                    {{ t('tab.' + tab) }}
                </button>
                }
            </div>

            @for (tab of games; track tab) {
            <div class="pane" ngTabPanel [value]="tab">
                <ng-template ngTabContent>
                    @if (tab === 'dig') {
                    <app-daily-dig />
                    } @else {
                    <app-casino-table [game]="tab === 'coin' ? 'coin' : 'blackjack'" />
                    }
                </ng-template>
            </div>
            }

            <button type="button" class="pmd-button" pmdDialogFooter (click)="dialogRef.close()">
                {{ t('leave') }}
            </button>
        </app-pmd-dialog-frame>
    `,
    styles: [
        `
            app-pmd-dialog-frame {
                width: 440px;
            }

            .title {
                font-size: calc(18px * var(--ui-font-scale, 1));
                margin: 0 0 6px;
            }

            .tabs {
                display: flex;
                gap: 6px;
                margin-bottom: 8px;
            }

            .tab {
                flex: 1;
                min-height: 24px;
                font-size: calc(12px * var(--ui-font-scale, 1));
                line-height: 1;
            }

            .tab[aria-selected='true'] {
                color: var(--pmd-gold-bright);
                border-color: var(--pmd-gold-bright);
                text-decoration: underline;
                text-underline-offset: 3px;
            }

            .pane[inert] {
                display: none;
            }
        `,
    ],
})
export class CasinoDialogComponent {
    protected readonly dialogRef = inject<DialogRef<void>>(DialogRef);
    private readonly dialogs = inject(DialogService);
    private readonly trans = inject(TranslationService);

    protected readonly games = GAMES;
    protected readonly game = signal<CasinoGame>('blackjack');

    protected selectGame(value: unknown): void {
        if (typeof value !== 'string' || !GAMES.includes(value as CasinoGame)) return;
        this.game.set(value as CasinoGame);
    }

    /** Aria owns Left/Right; Up/Down lets a controller leave the tab strip. */
    protected onTabKeydown(event: KeyboardEvent): void {
        if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return;
        event.preventDefault();
        event.stopPropagation();
        this.dialogs.walkFocus(event.key === 'ArrowDown' ? 1 : -1);
    }

    protected t(key: string): string {
        const value = this.trans.instant(`story.casino.${key}`);
        return typeof value === 'string' ? value : key;
    }
}
