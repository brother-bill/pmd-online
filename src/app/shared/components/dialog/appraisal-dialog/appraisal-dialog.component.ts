import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { DialogRef } from '@angular/cdk/dialog';
import { TranslationService } from '@singularity/ngx-utils';
import { PmdDialogFrameComponent } from '../pmd-dialog-frame/pmd-dialog-frame.component';
import { PmdDialogScrollDirective } from '../pmd-dialog-frame/pmd-dialog-scroll.directive';
import { PmdScrollShellComponent } from '../../scrollbar/pmd-scroll-shell.component';
import { SaveService } from '../../../../core/services/save/save.service';
import { DEPOSIT_BOX_IDS } from '../../../config/deposit-box.config';
import { getItemDef } from '../../../config/item-registry';
import { openDepositBox } from '../../../lib/items/deposit-box';

/**
 * Xatu's appraisal (doc 30 §1.3.4) — the counter that opens the deposit boxes
 * a team carries out of a dungeon.
 *
 * The whole feature on this side is: list the boxes in the bag, take one,
 * put back what was inside. Both writes go through `SaveService` — the box
 * leaves the bag BEFORE the prize lands, because the other order is the one
 * that can be made to mint items by clicking twice.
 *
 * Deliberately not `ItemGrantService`: a grant is an exactly-once debt keyed
 * on the event that owes it (a mission reward, a rank tier), and an appraisal
 * has no such key — it is a transaction, like a shop purchase, and the
 * consumed box IS its record. `canAddToBag` is checked first so a full bag
 * refuses the appraisal rather than eating the box.
 */
const APPRAISAL_STYLES = `
    app-pmd-dialog-frame {
        width: 380px;
        max-height: calc(70dvh * var(--ui-dialog-zoom-inv, 0.3333));
    }

    /* The title is i18n-keyed and ja.json renders it in kana, which the
       80-codepoint game font does not carry — so the heading is sized by a
       fallback face and must state its own line box rather than inherit the
       global h2.title 0.625. Same rule, same reason, as the Kecleon
       counter's; ui-scale.config.spec.ts fails if a title skips it. */
    app-pmd-dialog-frame h2.title {
        line-height: 1.2;
    }

    .title {
        margin: 0 0 8px;
        font-size: calc(16px * var(--ui-font-scale, 1));
    }

    .body {
        margin: 0 0 8px;
        font-size: calc(13px * var(--ui-font-scale, 1));
        line-height: 1.5;
    }

    .actions {
        display: flex;
        flex-direction: column;
        gap: 4px;
        margin-top: 8px;
        overflow-y: auto;
    }

    .action {
        font-size: calc(12px * var(--ui-font-scale, 1));
        padding: 7px 12px;
        text-align: left;
    }

    .note {
        margin: 8px 0 0;
        font-size: calc(11px * var(--ui-font-scale, 1));
        color: var(--pmd-gold-bright);
    }
`;

interface BoxRow {
    itemId: string;
    name: string;
    qty: number;
}

@Component({
    selector: 'app-appraisal-dialog',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [PmdDialogFrameComponent, PmdDialogScrollDirective, PmdScrollShellComponent],
    template: `
        <app-pmd-dialog-frame [label]="t('story.square.appraisal.title')" scroll="child">
            <h2 class="title" pmdDialogHeader>{{ t('story.square.appraisal.title') }}</h2>
            <p class="body">{{ t('story.square.appraisal.lede') }}</p>
            <app-pmd-scroll-shell fill>
                <div class="actions" appPmdDialogScroll>
                    @for (row of boxes(); track row.itemId) {
                    <button
                        type="button"
                        class="pmd-button action"
                        [disabled]="busy()"
                        (click)="open(row)">
                        {{ t('story.square.appraisal.open', { item: row.name }) }}
                        @if (row.qty > 1) { <small>×{{ row.qty }}</small> }
                    </button>
                    } @if (boxes().length === 0) {
                    <p class="body">{{ t('story.square.appraisal.none') }}</p>
                    }
                </div>
            </app-pmd-scroll-shell>
            @if (outcome()) {
            <p class="note" role="status">{{ outcome() }}</p>
            }
            <button
                pmdDialogFooter
                type="button"
                class="pmd-button action"
                (click)="dialogRef.close()">
                {{ t('story.square.appraisal.close') }}
            </button>
        </app-pmd-dialog-frame>
    `,
    styles: [APPRAISAL_STYLES],
})
export class AppraisalDialogComponent {
    protected readonly dialogRef = inject<DialogRef<void>>(DialogRef);
    private readonly save = inject(SaveService);
    private readonly trans = inject(TranslationService);

    protected readonly boxes = signal<BoxRow[]>([]);
    protected readonly outcome = signal('');
    /** One appraisal at a time: the bag write and the prize write are two. */
    protected readonly busy = signal(false);

    constructor() {
        void this.refresh();
    }

    private async refresh(): Promise<void> {
        const bag = await this.save.getBag();
        this.boxes.set(
            bag
                .filter(row => DEPOSIT_BOX_IDS.includes(row.itemId))
                // Stuck copies cannot be handed over (doc 30 §1.4), so the
                // row counts only what the player can actually give him.
                .map(row => ({
                    itemId: row.itemId,
                    name: getItemDef(row.itemId)?.name ?? row.itemId,
                    qty: row.qty - (row.stickyQty ?? 0),
                }))
                .filter(row => row.qty > 0),
        );
    }

    protected async open(row: BoxRow): Promise<void> {
        if (this.busy()) return;
        this.busy.set(true);
        try {
            const prize = openDepositBox(row.itemId, Math.random());
            if (!prize) return;
            // Room first: a full bag must refuse the appraisal, not swallow
            // the box and hand back nothing.
            if (!(await this.save.canAddToBag(prize))) {
                this.outcome.set(this.t('story.square.appraisal.nobag'));
                return;
            }
            if (!(await this.save.removeFromBag(row.itemId, 1))) return;
            await this.save.addToBag(prize, 1);
            this.outcome.set(
                this.t('story.square.appraisal.opened', {
                    item: row.name,
                    prize: getItemDef(prize)?.name ?? prize,
                }),
            );
            await this.refresh();
        } finally {
            this.busy.set(false);
        }
    }

    protected t(key: string, params?: Record<string, string | number>): string {
        const value = this.trans.instant(key, params);
        return typeof value === 'string' ? value : key;
    }
}
