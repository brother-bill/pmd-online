import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { TranslationService } from '@singularity/ngx-utils';
import { PmdDialogFrameComponent } from '../../../../../shared/components/dialog/pmd-dialog-frame/pmd-dialog-frame.component';
import { PmdDialogScrollDirective } from '../../../../../shared/components/dialog/pmd-dialog-frame/pmd-dialog-scroll.directive';
import { PmdScrollShellComponent } from '../../../../../shared/components/scrollbar/pmd-scroll-shell.component';
import { ItemIconComponent } from '../../../../../shared/components/item-icon/item-icon.component';
import { PAGE_LANGUAGE } from '../../../../../core/services/i18n/page-language';
import { SaveService } from '../../../../../core/services/save/save.service';
import { isDepositBox } from '../../../../../shared/config/deposit-box.config';
import { isTreasureBox, treasureBoxFoe } from '../../../../../shared/config/treasure-box.config';
import { openDepositBox } from '../../../../../shared/lib/items/deposit-box';
import { hasItemIcon } from '../../../../../shared/lib/items/item-icon';
import { itemNameText } from '../../../../../shared/lib/items/item-name';
import {
    openFoeTreasureBox,
    openTreasureBox,
    treasureBoxFoeSpecies,
} from '../../../../../shared/lib/items/treasure-box';
import { LibGameButtonDirective } from '@singularity/ngx-ui';

/**
 * Xatu's appraisal (doc 30 §1.3.4) — the counter that opens the deposit boxes
 * and Treasure Boxes (doc 88 §5) a team carries out of a dungeon.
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
        font-size: max(var(--ui-text-floor, 0px), calc(11px * var(--ui-font-scale, 1)));
        color: var(--pmd-gold-bright);
    }

    /* The picture beside a name. The box is always there, art or not, and
       its negative margins leave the line box to the text, so every row is
       one height. */
    .item-art {
        display: inline-flex;
        width: 1.5em;
        height: 1.5em;
        margin-block: -0.5em;
        margin-inline-end: 0.4em;
        vertical-align: middle;
    }

    .item-art app-item-icon {
        width: 100%;
        height: 100%;
    }
`;

interface BoxRow {
    itemId: string;
    qty: number;
    /** The species that left a Treasure Box, when the box remembers it: two such boxes share a name. */
    foe: string | null;
}

/** What the last press came to: the box and what was in it, or no room in the bag. */
type Outcome = { boxId: string; prizeId: string } | 'nobag';

@Component({
    selector: 'app-appraisal-dialog',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [ItemIconComponent, LibGameButtonDirective, PmdDialogFrameComponent, PmdDialogScrollDirective, PmdScrollShellComponent],
    template: `
        <app-pmd-dialog-frame [label]="t('story.square.appraisal.title')" scroll="child">
            <h2 class="title" pmdDialogHeader>{{ t('story.square.appraisal.title') }}</h2>
            <p class="body">{{ t('story.square.appraisal.lede') }}</p>
            <app-pmd-scroll-shell fill>
                <div class="actions" appPmdDialogScroll>
                    @for (row of boxes(); track row.itemId) {
                    <button
                        type="button"
                        libGameBtn variant="secondary" class="action"
                        [disabled]="busy()"
                        (click)="open(row)">
                        <span class="item-art" aria-hidden="true">
                            @if (hasIcon(row.itemId)) {
                            <app-item-icon [itemId]="row.itemId" (failed)="iconFailed(row.itemId)" />
                            }
                        </span>
                        {{ t('story.square.appraisal.open', { item: itemName(row.itemId) }) }}
                        @if (row.foe) { <small>{{ t('story.square.appraisal.left-by', { species: row.foe }) }}</small> }
                        @if (row.qty > 1) { <small>×{{ row.qty }}</small> }
                    </button>
                    } @if (boxes().length === 0) {
                    <p class="body">{{ t('story.square.appraisal.none') }}</p>
                    }
                </div>
            </app-pmd-scroll-shell>
            @if (outcomeText(); as text) {
            <p class="note" role="status">
                @if (prizeIcon(); as itemId) {
                <span class="item-art" aria-hidden="true">
                    <app-item-icon [itemId]="itemId" (failed)="iconFailed(itemId)" />
                </span>
                }
                {{ text }}
            </p>
            }
        </app-pmd-dialog-frame>
    `,
    styles: [APPRAISAL_STYLES],
})
export class AppraisalDialogComponent {
    private readonly save = inject(SaveService);
    private readonly trans = inject(TranslationService);
    /** Read by `t`, so every name and line follows a language switch. */
    private readonly language = inject(PAGE_LANGUAGE);

    protected readonly boxes = signal<BoxRow[]>([]);
    private readonly outcome = signal<Outcome | null>(null);
    protected readonly outcomeText = computed(() => {
        const outcome = this.outcome();
        if (!outcome) return '';
        if (outcome === 'nobag') return this.t('story.square.appraisal.nobag');
        return this.t('story.square.appraisal.opened', {
            item: this.itemName(outcome.boxId),
            prize: this.itemName(outcome.prizeId),
        });
    });
    /** The prize, while it has a picture to draw. */
    protected readonly prizeIcon = computed(() => {
        const outcome = this.outcome();
        return outcome && outcome !== 'nobag' && this.hasIcon(outcome.prizeId) ? outcome.prizeId : null;
    });
    /** Items whose every icon link failed: the name stands alone. */
    private readonly brokenIcons = signal<ReadonlySet<string>>(new Set());
    /** One appraisal at a time: the bag write and the prize write are two. */
    protected readonly busy = signal(false);

    constructor() {
        void this.refresh();
    }

    private async refresh(): Promise<void> {
        const bag = await this.save.getBag();
        this.boxes.set(
            bag
                .filter(row => isDepositBox(row.itemId) || isTreasureBox(row.itemId))
                // Stuck copies cannot be handed over (doc 30 §1.4), so the
                // row counts only what the player can actually give him.
                .map(row => ({
                    itemId: row.itemId,
                    qty: row.qty - (row.stickyQty ?? 0),
                    foe: treasureBoxFoeSpecies(row.itemId),
                }))
                .filter(row => row.qty > 0),
        );
    }

    protected async open(row: BoxRow): Promise<void> {
        if (this.busy()) return;
        this.busy.set(true);
        try {
            const prize = await this.draw(row.itemId);
            if (!prize) return;
            // Room first: a full bag must refuse the appraisal, not swallow
            // the box and hand back nothing.
            if (!(await this.save.canAddToBag(prize))) {
                this.outcome.set('nobag');
                return;
            }
            if (!(await this.save.removeFromBag(row.itemId, 1))) return;
            await this.save.addToBag(prize, 1);
            this.outcome.set({ boxId: row.itemId, prizeId: prize });
            await this.refresh();
        } finally {
            this.busy.set(false);
        }
    }

    /**
     * What is inside one box. A Treasure Box leans toward the foe that left
     * it; one from before boxes remembered that leans toward the team as it
     * stands now.
     */
    private async draw(boxId: string): Promise<string | null> {
        if (!isTreasureBox(boxId)) return openDepositBox(boxId, Math.random());
        if (treasureBoxFoe(boxId) !== null) {
            return openFoeTreasureBox(treasureBoxFoeSpecies(boxId), {
                ordinary: Math.random(),
                foe: Math.random(),
                item: Math.random(),
            });
        }
        const team = await this.save.getParty();
        return openTreasureBox(
            team.map(member => member.species),
            { team: Math.random(), item: Math.random() },
        );
    }

    protected itemName(itemId: string): string {
        return itemNameText(itemId, (key, params) => this.t(key, params));
    }

    protected hasIcon(itemId: string): boolean {
        return hasItemIcon(itemId) && !this.brokenIcons().has(itemId);
    }

    protected iconFailed(itemId: string): void {
        this.brokenIcons.update(set => new Set(set).add(itemId));
    }

    protected t(key: string, params?: Record<string, string | number>): string {
        this.language();
        const value = this.trans.instant(key, params);
        return typeof value === 'string' ? value : key;
    }
}
