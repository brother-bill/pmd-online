import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { TranslationService } from '@singularity/ngx-utils';
import { PmdDialogFrameComponent } from '../pmd-dialog-frame/pmd-dialog-frame.component';
import { PmdDialogScrollDirective } from '../pmd-dialog-frame/pmd-dialog-scroll.directive';
import { SaveService } from '../../../../core/services/save/save.service';
import { SyncService } from '../../../../core/services/sync/sync.service';
import {
    bagSlotsUsed,
    planGrants,
    readGrantSpace,
    storageShortfall,
    storageUsed,
    type GrantSpace,
} from '../../../../core/services/grant/grant-space';
import {
    STORAGE_COUNTER_KEYS,
    STORAGE_POOLS,
    copiesFreeing,
    perPool,
    storagePoolFor,
    type StoragePool,
} from '../../../lib/items/storage-pools';
import { BALANCE } from '../../../config/balance.config';
import { describeItem } from '../../../config/item-registry';
import { bagTmFacts } from '../../bag-row/bag-row-label';
import { MoveBoxComponent } from '../../move-box/move-box.component';
import { hasItemIcon } from '../../../lib/items/item-icon';
import { itemNameText } from '../../../lib/items/item-name';
import { PAGE_LANGUAGE } from '../../../../core/services/i18n/page-language';
import { PmdCursorListDirective } from '../../cursor-list/pmd-cursor-list.directive';
import { PmdCursorRailComponent } from '../../cursor-list/pmd-cursor-rail.component';
import { PmdCursorRowDirective } from '../../cursor-list/pmd-cursor-row.directive';
import { ItemIconComponent } from '../../item-icon/item-icon.component';
import { AutoScrollOverflowDirective } from '../../../directives/auto-scroll-overflow.directive';
import { PmdScrollShellComponent } from '../../scrollbar/pmd-scroll-shell.component';
import { LibGameButtonDirective } from '@singularity/ngx-ui';

/** One item waiting to be taken. `key` is how the caller identifies it back. */
export interface MakeRoomIncoming {
    key: string;
    itemId: string;
    qty: number;
    /** `story.grant.from.*` suffix — who is handing it over. */
    source?: string;
}

export interface MakeRoomData {
    incoming: MakeRoomIncoming[];
}

/** Keys of the items the player chose to leave behind. */
export interface MakeRoomChoice {
    declined: string[];
}

/**
 * The player's answer, or undefined when they dismissed the panel without
 * one — which deliberately means "not decided": owed items stay owed and
 * are offered again rather than vanishing.
 */
export type MakeRoomResult = MakeRoomChoice | undefined;

/** A pile the player could throw away, as read from the save. */
interface OwnedPile {
    itemId: string;
    qty: number;
    /** How many units this button throws away. */
    discardQty: number;
}

interface OwnedRow extends OwnedPile {
    name: string;
}

/** One storage limit's counter line, visible and spoken. */
interface StorageCounter {
    pool: StoragePool;
    label: string;
    aria: string;
}

interface IncomingRow extends MakeRoomIncoming {
    name: string;
    fits: boolean;
}

/**
 * Who is handing the item over, as whole literal keys rather than a
 * `story.grant.from.${source}` template — `validate:story-keys` scans for
 * string literals, and a key it cannot see is a key it cannot guard.
 */
const SOURCE_KEYS: Record<string, string> = {
    rank: 'story.grant.from.rank',
    mission: 'story.grant.from.mission',
    bonus: 'story.grant.from.bonus',
    dig: 'story.grant.from.dig',
    harvest: 'story.grant.from.harvest',
    pickup: 'story.grant.from.pickup',
    boss: 'story.grant.from.boss',
    haul: 'story.grant.from.haul',
    clear: 'story.grant.from.clear',
    dojo: 'story.grant.from.dojo',
    loot: 'story.grant.from.loot',
    shop: 'story.grant.from.shop',
    storage: 'story.grant.from.storage',
    held: 'story.grant.from.held',
    fishing: 'story.grant.from.fishing',
    yard: 'story.grant.from.yard',
    sentry: 'story.grant.from.sentry',
    gift: 'story.grant.from.gift',
    spares: 'story.grant.from.spares',
    generic: 'story.grant.from.generic',
};

/**
 * The make-room step (owner playtest 2026-09-12, refined the same day).
 *
 * The complaint it answers is not really "the bag filled up" — it is that
 * item space carried no weight: loot that would not fit was quietly pushed
 * into a withdraw-only bin that grew forever, so players stockpiled dozens
 * of items with no repercussion, and a reward handed over inside an
 * unskippable cutscene had nowhere to go at all. The caps bite now, and
 * this panel is what makes that fair: whenever items arrive with no room,
 * the player gets to clear space on EITHER side — the bag or Kangaskhan's
 * storage — so they have a chance to keep anything they receive.
 *
 * It takes the whole arrival at once. A cleared expedition can walk out
 * with a dozen spare items, and asking about them one panel at a time
 * (each freed slot swallowed by the next item) would be a worse chore than
 * the bin ever was. The incoming list shows the cumulative plan: what fits
 * now, and what is still homeless after everything before it lands.
 *
 * Two properties hold no matter what the player presses:
 *
 *  - nothing is silently dropped — every exit either places an item,
 *    leaves it behind by name, or leaves it owed in `pmdPendingGrants`;
 *  - the cutscene can always continue — Continue is never disabled and
 *    dismissing the panel resolves, so nothing waits on space that cannot
 *    be made.
 *
 * A starred item (`favorite-items.ts`, owner 2026-12-26) is listed with its
 * star and no Throw away: that button takes a whole pile, and a favorite is
 * left out of everything that discards several at once. Leaving the arrival
 * behind, or owed, is still there when every pile is starred.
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
    imports: [LibGameButtonDirective,
        ItemIconComponent,
        MoveBoxComponent,
        PmdCursorListDirective,
        PmdCursorRailComponent,
        PmdCursorRowDirective,
        PmdDialogFrameComponent,
        PmdDialogScrollDirective,
        AutoScrollOverflowDirective,
        PmdScrollShellComponent,
    ],
    template: `
        <app-pmd-dialog-frame [label]="t('story.grant.title')" scroll="child">
            <h2 class="title" pmdDialogHeader>{{ t('story.grant.title') }}</h2>

            <p class="body">{{ headline() }}</p>
            <p class="state" role="status">{{ stateLine() }}</p>

            <app-pmd-scroll-shell fill>
            <div class="lists" appPmdDialogScroll>
                <h3 class="section">{{ t('story.grant.incomingSection') }}</h3>
                <ul class="rows">
                    @for (row of incoming(); track row.key) {
                    <li class="row inline">
                        <span class="mark" aria-hidden="true">{{ row.fits ? '✔' : '✖' }}</span>
                        <span class="item-art" aria-hidden="true">
                            @if (hasIcon(row.itemId)) {
                            <app-item-icon [itemId]="row.itemId" (failed)="iconFailed(row.itemId)" />
                            }
                        </span>
                        <span class="name" appAutoScrollLine (mouseenter)="hovered.set(row.itemId)">{{ row.name }}</span>
                        <span class="detail">×{{ row.qty }}</span>
                        <span class="fitness">{{
                            row.fits ? t('story.grant.rowFits') : t('story.grant.rowHomeless')
                        }}</span>
                        <button
                            type="button"
                            libGameBtn variant="secondary" class="action"
                            [attr.aria-label]="t('story.grant.aria.leave', { item: row.name })"
                            (click)="leave(row)">
                            {{ t('story.grant.leaveRow') }}
                        </button>
                    </li>
                    } @empty {
                    <li class="row">{{ t('story.grant.nothingLeft') }}</li>
                    }
                </ul>

                <h3 class="section">
                    {{ t('story.grant.bagSection') }}
                    <span class="usage">{{ bagSlotsUsed(space()) }}/{{ space().bagCap }}</span>
                </h3>
                <ul class="rows">
                    @for (row of bag(); track row.itemId) {
                    <li class="row inline">
                        <span class="item-art" aria-hidden="true">
                            @if (hasIcon(row.itemId)) {
                            <app-item-icon [itemId]="row.itemId" (failed)="iconFailed(row.itemId)" />
                            }
                        </span>
                        <span class="name" appAutoScrollLine (mouseenter)="hovered.set(row.itemId)">{{ row.name }}</span>
                        <span class="detail">×{{ row.qty }}</span>
                        @if (isFavorite(row.itemId)) {
                        <span class="kept"><span aria-hidden="true">★ </span>{{ t('story.register.menu.favorite') }}</span>
                        } @else if (confirming() === 'bag:' + row.itemId) {
                        <button
                            type="button"
                            libGameBtn variant="secondary" class="action danger"
                            [attr.aria-label]="
                                t('story.grant.aria.confirmDiscard', { item: row.name, n: row.discardQty })
                            "
                            (click)="discardFromBag(row)">
                            {{ t('story.grant.confirmYes') }}
                        </button>
                        <button type="button" libGameBtn variant="secondary" class="action" (click)="confirming.set(null)">
                            {{ t('story.grant.confirmNo') }}
                        </button>
                        } @else {
                        <button
                            type="button"
                            libGameBtn variant="secondary" class="action"
                            [attr.aria-label]="
                                t('story.grant.aria.throwAway', { item: row.name, n: row.discardQty })
                            "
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

                <!-- One counter per limit the arrivals count toward (doc 57):
                     discarding from the other one would make no room. -->
                <h3 class="section storage-counters">
                    @for (counter of storageCounters(); track counter.pool) {
                    <span class="counter">
                        <span aria-hidden="true">{{ counter.label }}</span>
                        <span class="sr-only">{{ counter.aria }}</span>
                    </span>
                    }
                </h3>
                <!-- A page of rows at a time: storage can hold a thousand kinds,
                     and drawing them all took the panel over 20 seconds. -->
                <ul
                    class="rows"
                    [appPmdCursorList]="storage()"
                    [pageSize]="storageRows"
                    #storageList="appPmdCursorList"
                    [ariaLabel]="t('story.storage.vault')">
                    @for (slot of storageList.window(); track slot.item.itemId) {
                    @let row = slot.item;
                    <li class="row inline" [appPmdCursorRow]="slot" (focusin)="storageList.pointTo(slot.index)">
                        <span class="item-art" aria-hidden="true">
                            @if (hasIcon(row.itemId)) {
                            <app-item-icon [itemId]="row.itemId" (failed)="iconFailed(row.itemId)" />
                            }
                        </span>
                        <span class="name" appAutoScrollLine (mouseenter)="hovered.set(row.itemId)">{{ row.name }}</span>
                        <span class="detail">×{{ row.qty }}</span>
                        @if (isFavorite(row.itemId)) {
                        <!-- Nothing to press, and still a stop: the cursor is on every row. -->
                        <span class="kept" data-lib-cursor [attr.tabindex]="slot.active ? 0 : -1" (focus)="hovered.set(row.itemId)"><span class="sr-only">{{ row.name }}, </span><span aria-hidden="true">★ </span>{{ t('story.register.menu.favorite') }}</span>
                        } @else if (confirming() === 'vault:' + row.itemId) {
                        <button
                            type="button"
                            libGameBtn variant="secondary" class="action danger"
                            [attr.tabindex]="slot.active ? 0 : -1"
                            [attr.aria-label]="
                                t('story.grant.aria.confirmDiscard', { item: row.name, n: row.discardQty })
                            "
                            (click)="discardFromStorage(row)">
                            {{ t('story.grant.confirmYes') }}
                        </button>
                        <button type="button" libGameBtn variant="secondary" class="action" [attr.tabindex]="slot.active ? 0 : -1" (click)="confirming.set(null)">
                            {{ t('story.grant.confirmNo') }}
                        </button>
                        } @else {
                        <button
                            type="button"
                            libGameBtn variant="secondary" class="action"
                            [attr.tabindex]="slot.active ? 0 : -1"
                            [attr.aria-label]="
                                t('story.grant.aria.throwAway', { item: row.name, n: row.discardQty })
                            "
                            (mouseenter)="hovered.set(row.itemId)"
                            (focus)="hovered.set(row.itemId)"
                            (click)="confirming.set('vault:' + row.itemId)">
                            {{ t('story.grant.throwAway', { n: row.discardQty }) }}
                        </button>
                        }
                    </li>
                    } @empty {
                    <li class="row">{{ t('story.grant.emptyStorage') }}</li>
                    }
                </ul>
                <!-- Named: the frame stands it in the footer, away from its list. -->
                <app-pmd-cursor-rail [list]="storageList" [hideSingle]="true" [label]="t('story.storage.vault')" />
            </div>
            </app-pmd-scroll-shell>

            @if (notice()) {
            <p class="notice" role="status">{{ notice() }}</p>
            }

            <!-- An item's description is English in every language; the
                 move box under a TM's marks its own English. -->
            <div class="info" [class.moves]="listsTm()" role="note" pmdDialogFooter>
                <span [attr.lang]="hovered() ? 'en' : null">{{ infoText() }}</span>
                @if (hoveredMove(); as move) {
                <app-move-box size="compact" [move]="move" [whole]="true" />
                }
            </div>
            <!-- Never disabled: this is the exit that cannot depend on space,
                 so a cutscene can always carry on. -->
            <button type="button" libGameBtn variant="secondary" class="continue" pmdDialogFooter (click)="finish()">
                {{ continueLabel() }}
            </button>
        </app-pmd-dialog-frame>
    `,
    styles: [
        `
            app-pmd-dialog-frame {
                width: 460px;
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
                font-size: max(var(--ui-text-floor, 0px), calc(11px * var(--ui-font-scale, 1)));
                opacity: 0.85;
            }

            .storage-counters {
                justify-content: flex-start;
                flex-wrap: wrap;
                column-gap: 16px;
            }

            .sr-only {
                position: absolute;
                width: 1px;
                height: 1px;
                padding: 0;
                margin: -1px;
                overflow: hidden;
                clip: rect(0, 0, 0, 0);
                white-space: nowrap;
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

            .mark {
                flex: 0 0 auto;
            }

            /* The item's picture. The box is there on every row, art or not,
               and is shorter than the row's button, so rows keep one height. */
            .item-art {
                display: inline-flex;
                flex: 0 0 auto;
                width: calc(16px * var(--ui-font-scale, 1));
                height: calc(16px * var(--ui-font-scale, 1));
            }

            .item-art app-item-icon {
                width: 100%;
                height: 100%;
            }

            /* One line, panned rather than ellipsed: this dialog asks the
               player to choose what to DROP, and a name they cannot finish
               reading is not a choice. appAutoScrollLine owns the
               overflow. */
            .name {
                flex: 1 1 auto;
                min-width: 0;
                white-space: nowrap;
            }

            .detail,
            .fitness {
                flex: 0 0 auto;
                opacity: 0.85;
            }

            .fitness {
                font-size: max(var(--ui-text-floor, 0px), calc(11px * var(--ui-font-scale, 1)));
            }

            /* In the Throw away button's place, and as tall as it. */
            .kept {
                flex: 0 0 auto;
                display: inline-flex;
                align-items: center;
                min-height: var(--ui-target-min, 24px);
                font-size: max(var(--ui-text-floor, 0px), calc(11px * var(--ui-font-scale, 1)));
                line-height: 1.2;
                color: var(--pmd-gold-bright);
                white-space: pre;
            }

            .action {
                flex: 0 0 auto;
                font-size: max(var(--ui-text-floor, 0px), calc(11px * var(--ui-font-scale, 1)));
                padding: 6px 8px;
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
                font-size: max(var(--ui-text-floor, 0px), calc(11px * var(--ui-font-scale, 1)));
                opacity: 0.85;
                line-height: 1.5;
            }

            /* With a TM listed, the lines its description and its move
               take, so pointing at one never moves the rows under the
               pointer. */
            .info.moves {
                min-height: calc(6 * 1.5em);
            }

            .continue {
                margin-top: 10px;
                align-self: flex-end;
                font-size: calc(12px * var(--ui-font-scale, 1));
                padding: 6px 14px;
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
    /** Read by `t`, so every name and line follows a language switch. */
    private readonly language = inject(PAGE_LANGUAGE);

    protected readonly bagSlotsUsed = bagSlotsUsed;
    protected readonly storageRows = BALANCE.makeRoomStorageRows;
    protected readonly space = signal<GrantSpace>({
        bag: [],
        bagCap: 0,
        storage: [],
        storageCaps: perPool(0),
    });
    /** Still wanted, in arrival order. Leaving a row removes it from here. */
    private readonly kept = signal<MakeRoomIncoming[]>([...this.data.incoming]);
    private readonly declined = signal<string[]>([]);
    private readonly bagPiles = signal<OwnedPile[]>([]);
    private readonly favorites = signal<ReadonlySet<string>>(new Set());
    private readonly storagePiles = signal<OwnedPile[]>([]);
    protected readonly bag = computed<OwnedRow[]>(() => this.named(this.bagPiles()));
    protected readonly storage = computed<OwnedRow[]>(() => this.named(this.storagePiles()));
    /** Items whose every icon link failed: the name stands alone. */
    private readonly brokenIcons = signal<ReadonlySet<string>>(new Set());
    protected readonly notice = signal('');
    protected readonly hovered = signal<string | null>(null);
    /** `'bag:<itemId>'` / `'vault:<itemId>'` while that row asks "Sure?". */
    protected readonly confirming = signal<string | null>(null);

    /** The plan: where each kept item lands if everything before it lands. */
    protected readonly incoming = computed<IncomingRow[]>(() => {
        const items = this.kept();
        const plan = planGrants(this.space(), items);
        return items.map((item, i) => ({
            ...item,
            name: this.itemLabel(item.itemId),
            fits: plan[i] !== null,
        }));
    });

    /**
     * The limits the arrivals count toward, in counter order — each of them
     * when the arrival mixes a berry, a chair and a plank. Read off everything the panel was
     * opened with, so leaving the last chair behind does not pull the home
     * counter out from under the player.
     */
    private readonly pools = computed<StoragePool[]>(() => {
        const wanted = new Set(this.data.incoming.map(item => storagePoolFor(item.itemId)));
        return STORAGE_POOLS.filter(pool => wanted.has(pool));
    });

    protected readonly storageCounters = computed<StorageCounter[]>(() => {
        const space = this.space();
        return this.pools().map(pool => {
            const params = { used: storageUsed(space, pool), max: space.storageCaps[pool] };
            return {
                pool,
                label: this.t(STORAGE_COUNTER_KEYS[pool].label, params),
                aria: this.t(STORAGE_COUNTER_KEYS[pool].aria, params),
            };
        });
    });

    private readonly homeless = computed(() => this.incoming().filter(row => !row.fits));

    protected readonly headline = computed(() => {
        const rows = this.kept();
        if (rows.length === 1) {
            return this.t('story.grant.body', {
                item: this.itemLabel(rows[0].itemId),
                n: rows[0].qty,
                from: this.t(SOURCE_KEYS[rows[0].source ?? 'generic'] ?? SOURCE_KEYS['generic']),
            });
        }
        return this.t('story.grant.bodyMany', { n: rows.length });
    });

    protected readonly stateLine = computed(() => {
        const stuck = this.homeless().length;
        if (stuck === 0) return this.t('story.grant.roomForAll');
        return this.t('story.grant.noRoom', { n: stuck });
    });

    protected readonly continueLabel = computed(() =>
        this.homeless().length === 0
            ? this.t('story.grant.continueAll')
            : this.t('story.grant.continueSome', { n: this.homeless().length }),
    );

    /** The move a TM under the cursor teaches, or null for anything else. */
    protected readonly hoveredMove = computed(() => bagTmFacts(this.hovered() ?? '')?.move ?? null);

    /** Whether any row is a TM: the info then keeps the height of one. */
    protected readonly listsTm = computed(() =>
        [this.incoming(), this.bag(), this.storage()].some(rows => rows.some(row => bagTmFacts(row.itemId) !== null)),
    );

    protected readonly infoText = computed(() => {
        const key = this.hovered();
        return key ? describeItem(key) : this.t('story.grant.hint');
    });

    constructor() {
        void this.refresh();
    }

    /** Leave one arrival behind, by name — never a silent drop. */
    protected leave(row: IncomingRow): void {
        this.declined.update(keys => [...keys, row.key]);
        this.kept.update(rows => rows.filter(item => item.key !== row.key));
        this.notice.set(this.t('story.grant.leftBehind', { item: row.name }));
    }

    protected async discardFromBag(row: OwnedRow): Promise<void> {
        this.confirming.set(null);
        // The whole stack, because the bag cap counts STACKS: dropping one
        // of five Oran Berries frees no slot and would read as a bug.
        const removed = await this.save.removeFromBag(row.itemId, row.discardQty);
        this.afterDiscard(removed, row);
        await this.refresh();
    }

    protected async discardFromStorage(row: OwnedRow): Promise<void> {
        this.confirming.set(null);
        // Only as much as the batch is short by in this item's limit: there is
        // no reason to make the player burn more than frees that room.
        const removed = await this.save.consumeFromStorage(row.itemId, row.discardQty);
        this.afterDiscard(removed, row);
        await this.refresh();
    }

    /**
     * Hand back what the player kept and what they left. Items that still do
     * not fit are NOT declined by pressing this — they stay owed, so walking
     * away costs nothing.
     */
    protected finish(): void {
        this.dialogRef.close({ declined: this.declined() });
    }

    private afterDiscard(removed: boolean, row: OwnedRow): void {
        this.notice.set(
            removed
                ? this.t('story.grant.discarded', { item: row.name, n: row.discardQty })
                : this.t('story.grant.discardFailed', { item: row.name }),
        );
        if (removed) this.sync.markDirty();
    }

    /** Starred in storage: no Throw away for it. */
    protected isFavorite(itemId: string): boolean {
        return this.favorites().has(itemId);
    }

    private itemLabel(itemId: string): string {
        return itemNameText(itemId, (key, params) => this.t(key, params));
    }

    private named(piles: readonly OwnedPile[]): OwnedRow[] {
        return piles.map(pile => ({ ...pile, name: this.itemLabel(pile.itemId) }));
    }

    protected hasIcon(itemId: string): boolean {
        return hasItemIcon(itemId) && !this.brokenIcons().has(itemId);
    }

    protected iconFailed(itemId: string): void {
        this.brokenIcons.update(set => new Set(set).add(itemId));
    }

    private async refresh(): Promise<void> {
        const space = await readGrantSpace(this.save);
        this.space.set(space);
        this.favorites.set(await this.save.getFavoriteItems());
        this.bagPiles.set(
            (await this.save.getBag()).map(entry => ({
                itemId: entry.itemId,
                qty: entry.qty,
                discardQty: entry.qty,
            })),
        );
        const short = storageShortfall(space, this.kept());
        const pools = this.pools();
        this.storagePiles.set(
            (await this.save.getStorage())
                .filter(entry => entry.qty > 0 && pools.includes(storagePoolFor(entry.itemId)))
                .map(entry => ({
                    itemId: entry.itemId,
                    qty: entry.qty,
                    discardQty: Math.max(
                        1,
                        copiesFreeing(entry.itemId, entry.qty, short[storagePoolFor(entry.itemId)] || 1),
                    ),
                })),
        );
    }

    protected t(key: string, params?: Record<string, string | number>): string {
        this.language();
        const value = this.trans.instant(key, params);
        return typeof value === 'string' ? value : key;
    }
}
