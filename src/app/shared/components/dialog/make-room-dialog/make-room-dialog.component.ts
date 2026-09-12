import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { TranslationService } from '@singularity/ngx-utils';
import { PmdDialogFrameComponent } from '../pmd-dialog-frame/pmd-dialog-frame.component';
import { SaveService } from '../../../../core/services/save/save.service';
import { SyncService } from '../../../../core/services/sync/sync.service';
import {
    grantDestination,
    readGrantSpace,
    storageShortfall,
    type GrantSpace,
} from '../../../../core/services/grant/grant-space';
import { describeItem, getItemDef } from '../../../config/item-registry';

export interface MakeRoomData {
    itemId: string;
    qty: number;
    /** i18n suffix under `story.grant.from.*` — who is handing this over. */
    source?: string;
}

/**
 * `take` — the player made room and wants it; `decline` — they chose to
 * leave it behind. Closing the dialog any other way resolves to undefined,
 * which deliberately means "not decided": the grant stays owed in the
 * ledger and is offered again at the next safe point rather than vanishing.
 */
export type MakeRoomResult = 'take' | 'decline' | undefined;

/**
 * Who is handing the item over, as whole literal keys rather than a
 * `story.grant.from.${source}` template — `validate:story-keys` scans for
 * string literals, and a key it cannot see is a key it cannot guard.
 */
const SOURCE_KEYS: Record<string, string> = {
    rank: 'story.grant.from.rank',
    mission: 'story.grant.from.mission',
    bonus: 'story.grant.from.bonus',
    coin: 'story.grant.from.coin',
    boss: 'story.grant.from.boss',
    clear: 'story.grant.from.clear',
    dojo: 'story.grant.from.dojo',
    generic: 'story.grant.from.generic',
};

interface Row {
    itemId: string;
    name: string;
    qty: number;
    /** How many units this button throws away. */
    discardQty: number;
}

/**
 * The make-room step (owner playtest 2026-09-12).
 *
 * The dead end it fixes: bag full, storage full, and a reward handed over
 * inside a cutscene the player cannot skip. Run loot in that state spills
 * to the withdraw-only locked bin, but a forced grant has no such landing
 * ground — and the locked bin would not have been one anyway, since
 * withdrawing from it needs the bag space that was missing.
 *
 * So the grant stops here and the player empties something. Two properties
 * hold no matter what they press:
 *
 *  - the item is never silently dropped — every exit either places it,
 *    declines it out loud, or leaves it owed in `pmdPendingGrants`;
 *  - the cutscene can always continue — "Leave it behind" is always
 *    available and so is closing the dialog, so nothing waits on space
 *    that cannot be made.
 *
 * Discards are two-press (Throw away → Sure?) rather than a nested confirm
 * dialog: this panel is already the interruption, and stacking another
 * modal on top of it inside a cutscene is how the frozen-run Resume bug
 * happened (hub-world.scene.ts, runHubEntryFlow).
 */
@Component({
    selector: 'app-make-room-dialog',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [PmdDialogFrameComponent],
    template: `
        <app-pmd-dialog-frame [label]="t('story.grant.title')" scroll="child">
            <h2 class="title" pmdDialogHeader>{{ t('story.grant.title') }}</h2>

            <p class="body">{{ headline() }}</p>
            <p class="state" role="status">{{ stateLine() }}</p>

            <div class="lists">
                <h3 class="section">{{ t('story.grant.bagSection') }}
                    <span class="usage">{{ space().bagStacks }}/{{ space().bagCap }}</span>
                </h3>
                <ul class="rows">
                    @for (row of bag(); track row.itemId) {
                    <li class="row inline">
                        <span class="name" (mouseenter)="hovered.set(row.itemId)">{{ row.name }}</span>
                        <span class="detail">×{{ row.qty }}</span>
                        @if (confirming() === 'bag:' + row.itemId) {
                        <button
                            type="button"
                            class="pmd-button action danger"
                            [attr.aria-label]="t('story.grant.aria.confirmDiscard', { item: row.name, n: row.discardQty })"
                            (click)="discardFromBag(row)">
                            {{ t('story.grant.confirmYes') }}
                        </button>
                        <button type="button" class="pmd-button action" (click)="confirming.set(null)">
                            {{ t('story.grant.confirmNo') }}
                        </button>
                        } @else {
                        <button
                            type="button"
                            class="pmd-button action"
                            [attr.aria-label]="t('story.grant.aria.throwAway', { item: row.name, n: row.discardQty })"
                            (mouseenter)="hovered.set(row.itemId)"
                            (focus)="hovered.set(row.itemId)"
                            (click)="confirming.set('bag:' + row.itemId)">
                            {{ t('story.grant.throwAway', { n: row.discardQty }) }}
                        </button>
                        }
                    </li>
                    } @empty {
                    <li class="row">{{ t('story.grant.emptyBag') }}</li>
                    }
                </ul>

                @if (storageShort() > 0 && storage().length > 0) {
                <h3 class="section">{{ t('story.grant.storageSection') }}
                    <span class="usage">{{ space().storageUsed }}/{{ space().storageCap }}</span>
                </h3>
                <ul class="rows">
                    @for (row of storage(); track row.itemId) {
                    <li class="row inline">
                        <span class="name" (mouseenter)="hovered.set(row.itemId)">{{ row.name }}</span>
                        <span class="detail">×{{ row.qty }}</span>
                        @if (confirming() === 'vault:' + row.itemId) {
                        <button
                            type="button"
                            class="pmd-button action danger"
                            [attr.aria-label]="t('story.grant.aria.confirmDiscard', { item: row.name, n: row.discardQty })"
                            (click)="discardFromStorage(row)">
                            {{ t('story.grant.confirmYes') }}
                        </button>
                        <button type="button" class="pmd-button action" (click)="confirming.set(null)">
                            {{ t('story.grant.confirmNo') }}
                        </button>
                        } @else {
                        <button
                            type="button"
                            class="pmd-button action"
                            [attr.aria-label]="t('story.grant.aria.throwAway', { item: row.name, n: row.discardQty })"
                            (mouseenter)="hovered.set(row.itemId)"
                            (focus)="hovered.set(row.itemId)"
                            (click)="confirming.set('vault:' + row.itemId)">
                            {{ t('story.grant.throwAway', { n: row.discardQty }) }}
                        </button>
                        }
                    </li>
                    }
                </ul>
                }
            </div>

            @if (notice()) {
            <p class="notice" role="status">{{ notice() }}</p>
            }

            <div class="info" role="note" pmdDialogFooter>{{ infoText() }}</div>
            <div class="choices" pmdDialogFooter>
                <button
                    type="button"
                    class="pmd-button take"
                    [disabled]="!fits()"
                    (click)="dialogRef.close('take')">
                    {{ t('story.grant.take', { item: itemName }) }}
                </button>
                <button type="button" class="pmd-button decline" (click)="dialogRef.close('decline')">
                    {{ t('story.grant.decline', { item: itemName }) }}
                </button>
            </div>
        </app-pmd-dialog-frame>
    `,
    styles: [
        `
            app-pmd-dialog-frame {
                width: 440px;
                max-height: calc(80dvh * var(--ui-dialog-zoom-inv, 0.3333));
            }

            .title {
                margin: 0 0 8px;
                font-size: calc(18px * var(--ui-font-scale, 1));
            }

            .body,
            .state {
                margin: 0 0 6px;
                font-size: calc(13px * var(--ui-font-scale, 1));
                line-height: 1.5;
            }

            .state {
                color: var(--pmd-gold);
            }

            .lists {
                overflow-y: auto;
                min-height: 0;
            }

            .section {
                display: flex;
                justify-content: space-between;
                align-items: baseline;
                gap: 8px;
                margin: 10px 0 4px;
                font-size: calc(13px * var(--ui-font-scale, 1));
                color: var(--pmd-gold);
            }

            .usage {
                font-size: calc(11px * var(--ui-font-scale, 1));
                opacity: 0.85;
            }

            .rows {
                list-style: none;
                margin: 0;
                padding: 0;
                display: flex;
                flex-direction: column;
                gap: 4px;
            }

            .row {
                font-size: calc(12px * var(--ui-font-scale, 1));
            }

            .row.inline {
                display: flex;
                align-items: center;
                gap: 8px;
            }

            .name {
                flex: 1 1 auto;
                min-width: 0;
                overflow: hidden;
                text-overflow: ellipsis;
                white-space: nowrap;
            }

            .detail {
                flex: 0 0 auto;
                opacity: 0.85;
            }

            .action {
                flex: 0 0 auto;
                font-size: calc(11px * var(--ui-font-scale, 1));
                padding: 3px 8px;
            }

            .action.danger {
                color: #ffd0d0;
            }

            .notice {
                margin: 8px 0 0;
                font-size: calc(12px * var(--ui-font-scale, 1));
            }

            .info {
                margin-top: 8px;
                font-size: calc(11px * var(--ui-font-scale, 1));
                opacity: 0.85;
                line-height: 1.5;
            }

            .choices {
                display: flex;
                flex-wrap: wrap;
                justify-content: flex-end;
                gap: 8px;
                margin-top: 10px;
            }

            .take,
            .decline {
                font-size: calc(12px * var(--ui-font-scale, 1));
                padding: 4px 14px;
            }

            .take[disabled] {
                opacity: 0.5;
                cursor: not-allowed;
            }
        `,
    ],
})
export class MakeRoomDialogComponent {
    protected readonly dialogRef = inject<DialogRef<MakeRoomResult>>(DialogRef);
    protected readonly data = inject<MakeRoomData>(DIALOG_DATA);
    private readonly save = inject(SaveService);
    private readonly sync = inject(SyncService);
    private readonly trans = inject(TranslationService);

    protected readonly itemName = getItemDef(this.data.itemId)?.name ?? this.data.itemId;

    protected readonly space = signal<GrantSpace>({
        bagStacks: 0,
        bagCap: 0,
        bagHasStack: false,
        storageUsed: 0,
        storageCap: 0,
    });
    protected readonly bag = signal<Row[]>([]);
    protected readonly storage = signal<Row[]>([]);
    protected readonly notice = signal('');
    protected readonly hovered = signal<string | null>(null);
    /** `'bag:<itemId>'` / `'vault:<itemId>'` while that row asks "Sure?". */
    protected readonly confirming = signal<string | null>(null);

    protected readonly fits = computed(
        () => grantDestination(this.space(), this.data.qty) !== null,
    );
    protected readonly storageShort = computed(() =>
        storageShortfall(this.space(), this.data.qty),
    );

    protected readonly headline = computed(() =>
        this.t('story.grant.body', {
            item: this.itemName,
            n: this.data.qty,
            from: this.t(SOURCE_KEYS[this.data.source ?? 'generic'] ?? SOURCE_KEYS['generic']),
        }),
    );

    protected readonly stateLine = computed(() =>
        this.fits()
            ? this.t('story.grant.roomNow', { item: this.itemName })
            : this.t('story.grant.noRoom'),
    );

    protected readonly infoText = computed(() => {
        const key = this.hovered();
        return key ? describeItem(key) : this.t('story.grant.hint');
    });

    constructor() {
        void this.refresh();
    }

    protected async discardFromBag(row: Row): Promise<void> {
        this.confirming.set(null);
        // The whole stack, because the bag cap counts STACKS: dropping one
        // of five Oran Berries frees no slot and would read as a bug.
        const removed = await this.save.removeFromBag(row.itemId, row.discardQty);
        this.afterDiscard(removed, row);
        await this.refresh();
    }

    protected async discardFromStorage(row: Row): Promise<void> {
        this.confirming.set(null);
        // Only as many as the grant is short by: storage is capped in item
        // COUNT, so there is no reason to make the player burn a whole stack.
        const removed = await this.save.consumeFromStorage(row.itemId, row.discardQty);
        this.afterDiscard(removed, row);
        await this.refresh();
    }

    private afterDiscard(removed: boolean, row: Row): void {
        this.notice.set(
            removed
                ? this.t('story.grant.discarded', { item: row.name, n: row.discardQty })
                : this.t('story.grant.discardFailed', { item: row.name }),
        );
        if (removed) this.sync.markDirty();
    }

    private itemLabel(itemId: string): string {
        return getItemDef(itemId)?.name ?? itemId;
    }

    private async refresh(): Promise<void> {
        const space = await readGrantSpace(this.save, this.data.itemId);
        this.space.set(space);
        this.bag.set(
            (await this.save.getBag()).map(entry => ({
                itemId: entry.itemId,
                name: this.itemLabel(entry.itemId),
                qty: entry.qty,
                discardQty: entry.qty,
            })),
        );
        const short = storageShortfall(space, this.data.qty);
        this.storage.set(
            (await this.save.getStorage())
                .filter(entry => entry.qty > 0)
                .map(entry => ({
                    itemId: entry.itemId,
                    name: this.itemLabel(entry.itemId),
                    qty: entry.qty,
                    discardQty: Math.max(1, Math.min(entry.qty, short)),
                })),
        );
    }

    protected t(key: string, params?: Record<string, string | number>): string {
        const value = this.trans.instant(key, params);
        return typeof value === 'string' ? value : key;
    }
}
