import { ChangeDetectionStrategy, Component, computed, inject, input, output } from '@angular/core';
import { TranslationService } from '@singularity/ngx-utils';
import { BALANCE } from '../../../shared/config/balance.config';
import { ColosseumRunService } from '../services/colosseum-run.service';
import type { ColosseumMatchup, ColosseumSide } from '../lib/colosseum-types';
import { PmdScrollShellComponent } from '../../../shared/components/scrollbar/pmd-scroll-shell.component';
import { PmdDialogScrollDirective } from '../../../shared/components/dialog/pmd-dialog-frame/pmd-dialog-scroll.directive';
import { ColosseumPieceComponent } from './colosseum-piece.component';
import { colosseumT, kitHitsCap, kitLineParams, kitSumLines, kitTotalLines, pct, reinforceNote } from './colosseum-hud.model';
import { LibGameButtonDirective } from '@singularity/ngx-ui';

/**
 * The kit panel (owner 2026-10-26: "how do I even view my list of
 * spoils/upgrades that are being applied?"). Always one press away: the
 * top bar's Kit button, K, or the pad's Y (`INPUT_ACTIONS.COLOSSEUM_KIT`).
 *
 * Every piece held, in plain words, with whom it reaches in the army once
 * there is one (the next bout's, or the one playing); then the total
 * (resolved on the army, after the caps, or the plain sum before the
 * draft), and the caps when the kit reaches one.
 */
@Component({
    selector: 'app-colosseum-kit-panel',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [LibGameButtonDirective, PmdScrollShellComponent, PmdDialogScrollDirective, ColosseumPieceComponent],
    template: `
        <div class="head">
            <h2 id="colosseum-kit-title" class="title">{{ t('story.colosseum.kit.title') }}</h2>
            <button type="button" libGameBtn variant="secondary" data-testid="colosseum-kit-close" (click)="closed.emit()">
                {{ t('story.colosseum.kit.close') }} ({{ hotkey() }})
            </button>
        </div>
        <app-pmd-scroll-shell class="body-shell">
            <div class="body" appPmdDialogScroll aria-labelledby="colosseum-kit-title" data-testid="colosseum-kit-panel">
                <p class="lede">{{ t('story.colosseum.kit.lede', { slots: slots }) }}</p>
                @if (kit().length === 0) {
                    <p class="empty">{{ t('story.colosseum.kit.empty') }}</p>
                } @else {
                    @if (!side()) {
                        <p class="note">{{ t('story.colosseum.kit.pickSide') }}</p>
                    }
                    <ol class="pieces">
                        @for (piece of kit(); track piece.id; let i = $index) {
                            <li class="piece" [attr.data-testid]="'colosseum-kit-piece-' + i">
                                <span class="slot">{{ t('story.colosseum.kit.piece', { n: i + 1 }) }}</span>
                                <app-colosseum-piece [piece]="piece" [matchup]="matchup()" [side]="side()" />
                            </li>
                        }
                    </ol>
                    @if (reinforceLine(); as line) {
                        <p class="note" [class.short]="line.short" data-testid="colosseum-kit-reinforce">{{ line.text }}</p>
                    }
                    @if (totals().length > 0) {
                    <section class="total" data-testid="colosseum-kit-total">
                        <h3 class="total-title">
                            {{ side() ? t('story.colosseum.kit.totalOn', { side: sideLabel() }) : t('story.colosseum.kit.total') }}
                        </h3>
                        <ul class="total-lines">
                            @for (line of totals(); track $index) {
                                <li>{{ line }}</li>
                            }
                        </ul>
                        @if (capped()) {
                            <p class="cap" data-testid="colosseum-kit-cap">{{ capNote }}</p>
                        }
                    </section>
                    }
                }
            </div>
        </app-pmd-scroll-shell>
    `,
    styles: [
        `
            :host {
                display: flex;
                flex-direction: column;
                gap: 12px;
                min-height: 0;
            }
            .head {
                display: flex;
                align-items: center;
                justify-content: space-between;
                gap: 16px;
            }
            .title {
                margin: 0;
                font-weight: normal;
                font-size: calc(16px * var(--ui-font-scale, 1));
                line-height: 0.625;
                color: var(--pmd-gold, #f8d030);
            }
            .body-shell {
                flex: 1 1 auto;
                min-height: 0;
            }
            .body {
                overflow-y: auto;
                min-height: 0;
                display: flex;
                flex-direction: column;
                gap: 14px;
                padding: 4px 6px 16px 0;
                font-size: max(var(--ui-text-floor, 0px), calc(12px * var(--ui-font-scale, 1)));
                line-height: 1.3;
            }
            .lede,
            .empty,
            .note,
            .cap {
                margin: 0;
            }
            .note {
                color: var(--pmd-info, #9fd3ff);
            }
            .note.short {
                color: var(--pmd-warn, #ffb347);
            }
            .cap {
                color: var(--pmd-warn, #ffb347);
            }
            .pieces {
                list-style: none;
                margin: 0;
                padding: 0;
                display: flex;
                flex-direction: column;
                gap: 10px;
            }
            .piece {
                display: flex;
                flex-direction: column;
                gap: 6px;
                padding: 10px 12px;
                border: 2px solid rgba(255, 255, 255, 0.22);
                border-radius: 6px;
                background: rgba(255, 255, 255, 0.05);
            }
            .slot {
                font-size: max(var(--ui-text-floor, 0px), calc(11px * var(--ui-font-scale, 1)));
                color: #b8c2d8;
            }
            .total {
                padding: 10px 12px;
                border: 2px solid var(--pmd-gold, #f8d030);
                border-radius: 6px;
                background: rgba(248, 208, 48, 0.08);
                display: flex;
                flex-direction: column;
                gap: 8px;
            }
            .total-title {
                margin: 0;
                font-weight: normal;
                font-size: max(var(--ui-text-floor, 0px), calc(13px * var(--ui-font-scale, 1)));
                line-height: 1.1;
                color: var(--pmd-gold, #f8d030);
            }
            .total-lines {
                margin: 0;
                padding-left: 1.2em;
                display: flex;
                flex-direction: column;
                gap: 4px;
            }
        `,
    ],
})
export class ColosseumKitPanelComponent {
    /** The bout the kit would fight in (the next one, or the one playing). */
    readonly matchup = input<ColosseumMatchup | null>(null);
    /** The side it goes on: the army's (Red), once there is an army. */
    readonly side = input<ColosseumSide | null>(null);
    /** The key or pad button that toggles the panel, for its Close label. */
    readonly hotkey = input('K');
    readonly closed = output<void>();

    private readonly run = inject(ColosseumRunService);
    private readonly trans = inject(TranslationService);
    protected readonly t = colosseumT(this.trans);

    protected sideLabel(): string {
        const side = this.side();
        return side ? this.t(`story.colosseum.side.${side}`) : '';
    }
    protected readonly slots = BALANCE.colosseum.kitSlots;

    protected readonly kit = computed(() => this.run.receipt()?.run.kit ?? []);

    private readonly lines = computed(() => {
        const kit = this.kit();
        const matchup = this.matchup();
        const side = this.side();
        return matchup && side ? kitTotalLines(kit, matchup, side) : kitSumLines(kit);
    });

    protected readonly totals = computed(() =>
        this.lines().map(line => this.t(`story.colosseum.affix.${line.key}`, kitLineParams(line))),
    );

    protected readonly capped = computed(() => kitHitsCap(this.lines()));

    /** Who the kit's reinforcements bring in the bout, or how many the side cap stops (#7349). */
    protected readonly reinforceLine = computed(() => {
        const matchup = this.matchup();
        const side = this.side();
        const note = matchup && side ? reinforceNote(this.kit(), matchup, side) : null;
        return note ? { text: this.t(note.key, note.params), short: note.short } : null;
    });

    protected readonly capNote = this.t('story.colosseum.kit.cap', {
        cap: pct(BALANCE.colosseum.kitStatCapPct),
        regenCap: pct(BALANCE.colosseum.kitRegenCapPct),
    });
}
