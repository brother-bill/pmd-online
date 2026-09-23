import { ChangeDetectionStrategy, Component, inject, signal, viewChild } from '@angular/core';
import { NgTemplateOutlet } from '@angular/common';
import { DialogRef } from '@angular/cdk/dialog';
import { TranslationService } from '@singularity/ngx-utils';
import { PmdDialogFrameComponent } from '../pmd-dialog-frame/pmd-dialog-frame.component';
import { PmdTabStripComponent } from '../pmd-tab-strip/pmd-tab-strip.component';
import type { PmdTab } from '../pmd-tab-strip/pmd-tab-strip.component';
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
 * ## The tabs are the shared strip's
 *
 * `PmdTabStripComponent` owns the roles, the roving tabindex,
 * `aria-selected`, Left/Right, the shoulder cycling and the device-labelled
 * cue — the same strip every other tabbed dialog uses. Nothing here claims a
 * role it does not implement (this app has form on that: the story choice
 * list once declared `role="listbox"` with neither a roving tabindex nor
 * arrow keys).
 *
 * The panel is a plain `@if` rather than a kept-alive `ngTabPanel`, and that
 * is load-bearing here: the Dig runs a `requestAnimationFrame` clock, and a
 * hidden-but-alive panel would keep a ten-second round running in a tab
 * nobody is looking at. (It is also what `preserveContent: false` used to
 * buy, said in one fewer moving part.)
 *
 * ## The footer is the table's command row
 *
 * The paid table's buttons (Deal, Hit/Stand/Double/Split, heads/tails) are
 * rendered in `[pmdDialogFooter]` next to Leave, from the `actions` template
 * `CasinoTableComponent` exposes — so they are always on screen and the body
 * only has to hold the table (owner, 2026-09-23: at 1440p "the coin-toss
 * button needs scrolling"). The Dig keeps its controls in its own panel.
 */
@Component({
    selector: 'app-casino-dialog',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [
        NgTemplateOutlet,
        PmdDialogFrameComponent,
        PmdTabStripComponent,
        CasinoTableComponent,
        DailyDigComponent,
    ],
    template: `
        <app-pmd-dialog-frame [label]="t('title')">
            <h2 class="title" pmdDialogHeader>{{ t('title') }}</h2>

            <app-pmd-tab-strip
                #strip="pmdTabStrip"
                class="tabs"
                pmdDialogHeader
                [tabs]="tabs"
                [selected]="game()"
                (selectedChange)="selectGame($event)"
                [ariaLabel]="t('tabs')" />

            <div
                class="pane"
                role="tabpanel"
                [id]="strip.panelId(game())"
                [attr.aria-labelledby]="strip.tabId(game())">
                @if (game() === 'dig') {
                <app-daily-dig />
                } @else {
                <app-casino-table [game]="game() === 'coin' ? 'coin' : 'blackjack'" />
                }
            </div>

            <div class="foot" pmdDialogFooter>
                @if (table(); as paid) {
                <ng-container [ngTemplateOutlet]="paid.actions()" />
                }
                <button type="button" class="pmd-button leave" (click)="dialogRef.close()">
                    {{ t('leave') }}
                </button>
            </div>
        </app-pmd-dialog-frame>
    `,
    styles: [
        `
            app-pmd-dialog-frame {
                width: 440px;
            }

            .title {
                font-size: calc(18px * var(--ui-font-scale, 1));
                margin: 0 0 2px;
            }

            .tabs {
                display: block;
                margin-bottom: 4px;
            }

            /* One row: the table's commands, then Leave at the far end. It
               wraps (Leave first to go) rather than clip on a narrow pane. */
            .foot {
                display: flex;
                flex-wrap: wrap;
                align-items: center;
                gap: 6px;
                margin-top: 4px;
                font-size: calc(13px * var(--ui-font-scale, 1));
                line-height: 1.2;
            }

            .leave {
                margin-left: auto;
            }
        `,
    ],
})
export class CasinoDialogComponent {
    protected readonly dialogRef = inject<DialogRef<void>>(DialogRef);
    private readonly trans = inject(TranslationService);

    protected readonly game = signal<CasinoGame>('blackjack');
    /** The paid table, when a paid tab is showing: its commands fill the footer. */
    protected readonly table = viewChild(CasinoTableComponent);
    /** Labels resolved once: the strip prints strings, not keys. */
    protected readonly tabs: readonly PmdTab<CasinoGame>[] = GAMES.map(key => ({
        key,
        label: this.t(`tab.${key}`),
    }));

    protected selectGame(value: CasinoGame): void {
        this.game.set(value);
    }

    protected t(key: string): string {
        const value = this.trans.instant(`story.casino.${key}`);
        return typeof value === 'string' ? value : key;
    }
}
