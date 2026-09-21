import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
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
 */
@Component({
    selector: 'app-casino-dialog',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [PmdDialogFrameComponent, PmdTabStripComponent, CasinoTableComponent, DailyDigComponent],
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
                display: block;
                margin-bottom: 8px;
            }
        `,
    ],
})
export class CasinoDialogComponent {
    protected readonly dialogRef = inject<DialogRef<void>>(DialogRef);
    private readonly trans = inject(TranslationService);

    protected readonly game = signal<CasinoGame>('blackjack');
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
