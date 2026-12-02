import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { TranslationService } from '@singularity/ngx-utils';
import { LibGameButtonDirective } from '@singularity/ngx-ui';
import { PmdDialogFrameComponent } from '../../../../../shared/components/dialog/pmd-dialog-frame/pmd-dialog-frame.component';
import { PmdCursorListDirective } from '../../../../../shared/components/cursor-list/pmd-cursor-list.directive';
import { PmdCursorRailComponent } from '../../../../../shared/components/cursor-list/pmd-cursor-rail.component';
import { PmdCursorRowDirective } from '../../../../../shared/components/cursor-list/pmd-cursor-row.directive';
import { getItemDef } from '../../../../../shared/config/item-registry';
import type { RescueOfferChoice, RescueOfferOption } from '../../../../../core/services/save/rescue-offer-escrow.service';

export interface RescueOfferData {
    /** What the fallen player may offer: the run's bag first, then storage. */
    options: RescueOfferOption[];
}

/** The pick, or null for "no item". Never undefined: the dialog cannot be dismissed without an answer. */
export type RescueOfferResult = RescueOfferChoice | null;

interface OfferRow {
    id: string;
    name: string;
    where: string;
    choice: RescueOfferChoice | null;
}

/**
 * "Offer a thank-you?" (owner 2026-12-02): asked once the fallen player has
 * chosen to post an SOS on the board, before it is posted.
 *
 * The first row is "No item", so the choice is always one press away from
 * posting without an offer. Every other row is ONE copy of an item, from the
 * bag the team was carrying or from storage at home, and says which: the
 * same item can be in both, and the player decides which pile pays.
 *
 * Nothing moves here. The scene posts the SOS with the offer and only then
 * sets the copy aside (`RescueOfferEscrowService`), so a post the board
 * refuses (and a code SOS, which cannot carry an item) takes nothing.
 */
@Component({
    selector: 'app-rescue-offer-dialog',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [LibGameButtonDirective, PmdDialogFrameComponent, PmdCursorListDirective, PmdCursorRowDirective, PmdCursorRailComponent],
    template: `
        <app-pmd-dialog-frame [label]="t('story.rescue.offer.title')" scroll="none">
            <h2 class="title" pmdDialogHeader>{{ t('story.rescue.offer.title') }}</h2>
            <p class="intro" pmdDialogHeader role="note">{{ t('story.rescue.offer.intro') }}</p>
            <div class="pane">
                <ul
                    class="rows"
                    [appPmdCursorList]="rows()"
                    pageSize="auto"
                    #offerList="appPmdCursorList"
                    cdkFocusInitial
                    [ariaLabel]="t('story.rescue.offer.list')">
                    @for (slot of offerList.window(); track slot.item.id) { @let row = slot.item;
                    <li class="row" [appPmdCursorRow]="slot">
                        <button
                            type="button"
                            libGameBtn variant="secondary" class="card"
                            [attr.tabindex]="slot.active ? 0 : -1"
                            [attr.aria-label]="row.name + ', ' + row.where"
                            (pointerenter)="offerList.pointTo(slot.index)"
                            (focus)="offerList.pointTo(slot.index)"
                            (click)="pick(row)">
                            <span class="card-name">{{ row.name }}</span>
                            <span class="card-where">{{ row.where }}</span>
                        </button>
                    </li>
                    }
                </ul>
                <app-pmd-cursor-rail [list]="offerList" />
            </div>
        </app-pmd-dialog-frame>
    `,
    styles: [
        `
            app-pmd-dialog-frame {
                width: 460px;
                max-width: calc(min(94dvw, var(--pmd-dialog-room-w, 94dvw)) * var(--ui-dialog-zoom-inv, 0.3333));
                max-height: calc(min(85dvh, var(--pmd-dialog-room-h, 85dvh)) * var(--ui-dialog-zoom-inv, 0.3333));
            }

            .title {
                margin: 0 0 4px;
                font-size: calc(18px * var(--ui-font-scale, 1));
            }

            .intro {
                margin: 0 0 6px;
                font-size: max(var(--ui-text-floor, 0px), calc(11px * var(--ui-font-scale, 1)));
                line-height: 1.35;
            }

            /* Definite, never derived from the rows it measures (doc 29 §3.6). */
            .pane {
                display: flex;
                flex-direction: column;
                min-width: 0;
                height: calc(240px * var(--ui-font-scale, 1));
                max-height: calc(48dvh * var(--ui-dialog-zoom-inv, 0.3333));
            }

            .rows {
                list-style: none;
                margin: 0;
                padding: 0;
                flex: 1;
                min-height: 0;
                overflow: hidden;
            }

            .row {
                margin: 0 0 4px;
            }

            .card {
                display: flex;
                flex-direction: column;
                gap: 2px;
                width: 100%;
                text-align: left;
                padding: 6px 8px;
            }

            .card-name {
                font-size: calc(13px * var(--ui-font-scale, 1));
                color: var(--pmd-gold-bright);
                line-height: 1.3;
            }

            .card-where {
                font-size: max(var(--ui-text-floor, 0px), calc(10px * var(--ui-font-scale, 1)));
                line-height: 1.3;
            }
        `,
    ],
})
export class RescueOfferDialogComponent {
    private readonly dialogRef = inject<DialogRef<RescueOfferResult>>(DialogRef);
    private readonly data = inject<RescueOfferData>(DIALOG_DATA);
    private readonly trans = inject(TranslationService);

    protected readonly rows = computed<OfferRow[]>(() => [
        { id: 'none', name: this.t('story.rescue.offer.none'), where: this.t('story.rescue.offer.none-detail'), choice: null },
        ...this.data.options.map(option => ({
            id: `${option.from}:${option.itemId}`,
            name: getItemDef(option.itemId)?.name ?? option.itemId,
            where: this.t(option.from === 'bag' ? 'story.rescue.offer.from-bag' : 'story.rescue.offer.from-storage', {
                count: String(option.count),
            }),
            choice: { itemId: option.itemId, from: option.from },
        })),
    ]);

    protected pick(row: OfferRow): void {
        this.dialogRef.close(row.choice);
    }

    /** Missing keys render AS the key (doc 14 §3) rather than as blank UI. */
    protected t(key: string, params?: Record<string, string>): string {
        const value = this.trans.instant(key, params);
        return typeof value === 'string' ? value : key;
    }
}
