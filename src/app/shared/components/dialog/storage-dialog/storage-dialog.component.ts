import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { DialogRef } from '@angular/cdk/dialog';
import { TranslateService } from '@ngx-translate/core';
import { SaveService } from '../../../../core/services/save/save.service';
import { SyncService } from '../../../../core/services/sync/sync.service';
import { ItemGrantService } from '../../../../core/services/grant/item-grant.service';
import { PmdDialogFrameComponent } from '../pmd-dialog-frame/pmd-dialog-frame.component';
import { PmdCursorListDirective } from '../../cursor-list/pmd-cursor-list.directive';
import { PmdCursorRailComponent } from '../../cursor-list/pmd-cursor-rail.component';
import { PmdCursorRowDirective } from '../../cursor-list/pmd-cursor-row.directive';
import { ITEM_CONFIGS } from '../../../types/dungeon-item-types';
import { describeItem } from '../../../config/item-registry';
import { slotsForQty } from '../../../lib/items/item-stacking';

/** A vault row: what is stored, plus whether it is an over-cap delivery. */
interface VaultRow {
    itemId: string;
    name: string;
    qty: number;
    stacks: number;
    /** Over-cap delivery, withdraw-only until vault space frees up. */
    locked: boolean;
}

/** What a row hands the cursor when a MOUSE passes over it (doc 29 §3.4). */
interface CursorPointer {
    pointTo(index: number): void;
}

/**
 * Kangaskhan Storage (doc 08 §4): move items bag ⇄ storage. Storage
 * capacity reads from the team rank tier (doc 04); the bag's slot cap
 * applies on withdraw. Over-cap deliveries (run loot banked past the cap)
 * sit in a locked bin — withdraw-only until space frees up.
 *
 * Pokémon management deliberately lives ONLY in the Chansey team dialog —
 * this used to duplicate the roster list (removed 2026-07-21).
 *
 * ## Two cursor lists, no scrollbars (doc 29 §7a)
 *
 * Every row here holds exactly ONE control — a Deposit or a Withdraw button,
 * with the name and the quantity as plain text beside it — so both lists are
 * `appPmdCursorList`s rather than Aria grids. Each renders the window that
 * fits (`pageSize="auto"`) with an `app-pmd-cursor-rail` under it, and the
 * frame declares `scroll="none"`: there is nothing off-window to scroll to.
 *
 * This is the dialog doc 29 §7 flagged as needing a decision first — "two
 * disjoint scrollers side by side … do not ship two lists both claiming
 * L1/R1 without answering §3.3's focus filter". The answer is that
 * `PmdCursorListDirective` already answers it, and both halves are needed
 * here for the first time: the L1/R1 registration is REFCOUNTED on the
 * gamepad service (the bag's teardown must not unregister the vault's
 * binding) and every pad subscription is FILTERED by whether the list
 * contains `document.activeElement` (or one press of L1 would turn both
 * pages at once). Two lists in one dialog is the case those two mechanisms
 * were written for; this is the consumer that exercises them.
 *
 * The locked bin is not a third list. It is the tail of the vault list, one
 * flag on the row — a 🔒 and the word "Locked" (never colour alone, 1.4.1),
 * and a Withdraw that routes to `withdrawLocked`. A third windowed list
 * would have meant a third 44px rail, and the bin is usually empty.
 *
 * Both panes wrap their list in a `.pane` flex column so the vault can have
 * twice the bag's share: the directive host-binds `flex: 1 1 0` on the list
 * ITSELF (that is what makes the measured box "what the container had left"
 * rather than "what the rows add up to"), so a ratio has to be stated one
 * level up or every list in a dialog gets an equal slice.
 */
@Component({
    selector: 'app-storage-dialog',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [
        PmdDialogFrameComponent,
        PmdCursorListDirective,
        PmdCursorRowDirective,
        PmdCursorRailComponent,
    ],
    template: `
        <!-- Nothing scrolls: both lists window their rows and the rails say
             which page you are on (doc 29). -->
        <app-pmd-dialog-frame label="Kangaskhan Storage" scroll="none">
            <h2 class="title" pmdDialogHeader>Kangaskhan Storage</h2>

            <div class="pane bag-pane">
                <h3 class="section">Your bag</h3>
                <ul
                    class="rows bag"
                    [appPmdCursorList]="bag()"
                    pageSize="auto"
                    #bagList="appPmdCursorList"
                    ariaLabel="Your bag">
                    @for (slot of bagList.window(); track slot.item.itemId) { @let row =
                    slot.item;
                    <li class="row inline" [appPmdCursorRow]="slot">
                        <span class="name">
                            {{ row.name }}
                            <!-- Marker + word, never colour alone (WCAG 1.4.1) -->
                            @if (row.stickyQty > 0) {
                            <span class="sticky-mark">🔒 {{ stickyMark() }} ×{{ row.stickyQty }}</span>
                            }
                        </span>
                        <span class="detail">
                            ×{{ row.qty }}
                            @if (row.stacks > 1) { · {{ row.stacks }} slots }
                        </span>
                        <button
                            type="button"
                            class="pmd-button action"
                            [disabled]="row.qty - row.stickyQty <= 0"
                            [attr.aria-label]="depositLabel(row)"
                            [attr.aria-current]="slot.active ? 'true' : null"
                            [attr.tabindex]="slot.active ? 0 : -1"
                            (pointerenter)="hoverRow($event, bagList, slot.index, row.itemId)"
                            (focus)="bagList.pointTo(slot.index); hovered.set(row.itemId)"
                            (click)="deposit(row.itemId)">
                            Deposit
                        </button>
                    </li>
                    } @empty {
                    <li class="row">Your bag is empty.</li>
                    }
                </ul>
                <app-pmd-cursor-rail [list]="bagList" />
            </div>

            <div class="pane vault-pane">
                <h3 class="section">
                    In storage <span class="usage">{{ used() }}/{{ cap() }}</span>
                    @if (lockedCount() > 0) {
                    <span class="usage locked-note">· 🔒 {{ lockedCount() }} over cap</span>
                    }
                </h3>
                <ul
                    class="rows vault"
                    [appPmdCursorList]="vaultRows()"
                    pageSize="auto"
                    #vaultList="appPmdCursorList"
                    ariaLabel="Items in storage">
                    @for (slot of vaultList.window(); track slot.item.itemId) { @let row =
                    slot.item;
                    <li class="row inline" [class.lockedrow]="row.locked" [appPmdCursorRow]="slot">
                        <span class="name">
                            {{ row.name }}
                            <!-- The locked bin, in words as well as colour (1.4.1) -->
                            @if (row.locked) {
                            <span class="sticky-mark">🔒 Locked</span>
                            }
                        </span>
                        <span class="detail">
                            ×{{ row.qty }}
                            @if (row.stacks > 1) { · {{ row.stacks }} slots }
                        </span>
                        <button
                            type="button"
                            class="pmd-button action"
                            [attr.aria-label]="withdrawLabel(row)"
                            [attr.aria-current]="slot.active ? 'true' : null"
                            [attr.tabindex]="slot.active ? 0 : -1"
                            (pointerenter)="hoverRow($event, vaultList, slot.index, row.itemId)"
                            (focus)="vaultList.pointTo(slot.index); hovered.set(row.itemId)"
                            (click)="takeBack(row)">
                            Withdraw
                        </button>
                    </li>
                    } @empty {
                    <li class="row">The item vault is empty.</li>
                    }
                </ul>
                <app-pmd-cursor-rail [list]="vaultList" />
            </div>

            @if (notice()) {
            <p class="notice" role="status">{{ notice() }}</p>
            }

            <div class="info" role="note" pmdDialogFooter>{{ infoText() }}</div>
            <button type="button" class="pmd-button close" pmdDialogFooter (click)="dialogRef.close()">
                Close
            </button>
        </app-pmd-dialog-frame>
    `,
    styles: [
        `
            /* A DEFINITE height, not a max-height, and it is load-bearing:
               pageSize="auto" measures the box each list is handed, so that
               box has to come from the PANEL and not from the rows in it. A
               content-sized panel is circular (the rows say how tall the body
               is, the body says how many rows there are) and settles on
               whatever the first paint measured — in practice one row. Same
               call dungeon-select and the register had to make. */
            app-pmd-dialog-frame {
                width: 440px;
                height: calc(92dvh * var(--ui-dialog-zoom-inv, 0.3333));
            }

            .title {
                margin: 0 0 8px;
                font-size: calc(18px * var(--ui-font-scale, 1));
            }

            .rows {
                list-style: none;
                margin: 0;
                padding: 0;
                /* No scroller and no flex of its own: PmdCursorListDirective
                   host-binds overflow: hidden plus flex: 1 1 0, and renders
                   exactly the rows that fit. */
            }

            /* The ratio lives HERE, not on the lists. The directive host-binds
               flex: 1 1 0 on the <ul> — an inline style, which beats anything
               stated here — because the measured box must be "what the
               container had left" rather than "what the rows add up to". So
               each list grows inside its own pane, and the PANES carry the
               share: two parts vault to one part bag, and the bag yields
               first. This is the station's list; the bag is the shelf you
               feed it from.

               min-height is a one-row floor each (heading + row + rail), so
               neither pane can be squeezed to a list with nothing in it. */
            .pane {
                display: flex;
                flex-direction: column;
                min-height: 0;
            }

            .bag-pane {
                flex: 1 2 auto;
                min-height: calc(104px * var(--ui-font-scale, 1));
            }

            .vault-pane {
                flex: 2 1 auto;
                min-height: calc(104px * var(--ui-font-scale, 1));
            }

            .usage {
                font-size: calc(11px * var(--ui-font-scale, 1));
                line-height: 1;
                color: #80d8ff;
            }

            .locked-note {
                color: var(--pmd-gold-bright);
            }

            .section {
                /* 4/2 rather than 6/4: two of these sit between the two
                   lists, so eight authored px of heading margin is a third
                   of a vault row on the viewport that has none to spare. */
                margin: 4px 0 2px;
                font-size: calc(12px * var(--ui-font-scale, 1));
                line-height: 1;
                opacity: 0.8;
            }

            .notice {
                margin: 8px 0 0;
                font-size: calc(11px * var(--ui-font-scale, 1));
                line-height: 1.2;
                color: #80d8ff;
            }

            .action {
                grid-area: slot;
                align-self: center;
                font-size: calc(11px * var(--ui-font-scale, 1));
                /* Stated, because this is screen space: 'normal' is
                   re-resolved AND re-rounded to whole device pixels at every
                   used font size (ui-scale.config.ts), and a button whose box
                   varies with the pane zoom desynchronises the measured window
                   from the rows it measured. */
                line-height: 1;
                padding: 6px 10px;
            }

            /* Uniform by arithmetic, never by a clip (doc 29 §6.1):

                 button  11 x 1 + 12 padding + 2 border = 25
                 row     25 + 8 padding + 2 border      = 35
                 stride  35 + 4 margin                  = 39

               min-height rather than height, and nothing sets overflow:
               hidden — if a future line breaks that arithmetic the rows grow,
               they do not silently lose content. Every line inside states its
               own box and ellipses rather than wrapping, because one taller
               row is a window that no longer matches what it measured. */
            .row {
                display: grid;
                grid-template-columns: 1fr auto;
                grid-template-areas: 'name slot';
                gap: 0 8px;
                box-sizing: border-box;
                min-height: calc(35px * var(--ui-font-scale, 1));
                align-items: center;
                background: rgba(255, 255, 255, 0.07);
                border: 1px solid rgba(255, 255, 255, 0.2);
                border-radius: 4px;
                padding: 4px 8px;
                margin-bottom: 4px;
                font-size: calc(13px * var(--ui-font-scale, 1));
            }

            /* Item rows fit on one line: name · ×qty · action button. */
            .row.inline {
                grid-template-columns: 1fr auto auto;
                grid-template-areas: 'name detail slot';
            }

            .row.lockedrow {
                border-color: rgba(255, 215, 0, 0.35);
                background: rgba(255, 215, 0, 0.06);
            }

            /* The cursor's row, so the window's position is visible without
               waiting for the focus ring (which is on the button inside). */
            .row.pmd-cursor-active {
                background: rgba(128, 216, 255, 0.18);
                border-color: rgba(128, 216, 255, 0.5);
            }

            .name {
                grid-area: name;
                /* A grid item's automatic minimum is min-content — wide
                   enough to hold the whole unbroken name — so the ellipsis
                   below never engages without this. */
                min-width: 0;
                line-height: 1;
            }

            .detail {
                grid-area: detail;
                font-size: calc(10px * var(--ui-font-scale, 1));
                line-height: 1;
                opacity: 0.6;
            }

            /* One line each, ellipsed: a wrapped line is a taller row, and one
               taller row desynchronises the measured window. */
            .name,
            .detail {
                white-space: nowrap;
                overflow: hidden;
                text-overflow: ellipsis;
            }

            /* Sticky pile (doc 30 §1.4) and the locked bin: the 🔒 and the
               word carry it — the colour is the third signal, not the only
               one. line-height 1 against its own size, not
               UI_FONT_LINE_HEIGHT: 🔒 is a glyph Pokemon-MD does not have and
               the game font's 0.625 box would collapse the fallback face that
               renders it. */
            .sticky-mark {
                margin-left: 6px;
                color: #ffcc80;
                font-size: calc(10px * var(--ui-font-scale, 1));
                line-height: 1;
                white-space: nowrap;
            }

            /* Two lines reserved, not three, and the reservation YIELDS.
               This pane is what the ticket calls out: it held a hard
               three-line block from the moment the dialog opened, whether
               or not anything was hovered, and on a landscape phone that
               block plus the Leave button was a 91px footer over a 122px
               body with a vault showing zero rows.

               Why a reservation at all: the text swaps as the cursor moves,
               and a pane that sized to each description would resize the
               lists above it on every arrow press. Two lines covers the item
               descriptions measured at this width; a longer one clips as
               the third line always did. flex: 0 1 auto is the yield —
               when the frame is short the pane shrinks to one line rather
               than taking it out of the vault. */
            .info {
                flex: 0 1 auto;
                height: calc(2 * 1.35 * 11px * var(--ui-font-scale, 1) + 6px);
                min-height: calc(1.35 * 11px * var(--ui-font-scale, 1));
                overflow: hidden;
                margin-top: 6px;
                padding-top: 4px;
                border-top: 1px solid rgba(255, 255, 255, 0.25);
                font-size: calc(11px * var(--ui-font-scale, 1));
                line-height: 1.35;
                opacity: 0.85;
            }

            .close {
                margin-top: 4px;
                align-self: flex-end;
                padding: 6px 14px;
            }
        `,
    ],
})
export class StorageDialogComponent {
    protected readonly dialogRef = inject<DialogRef<void>>(DialogRef);
    private readonly save = inject(SaveService);
    private readonly sync = inject(SyncService);
    private readonly grants = inject(ItemGrantService);
    private readonly trans = inject(TranslateService);

    /**
     * A row is an item id; `stacks` is how many BAG SLOTS it costs under the
     * stacking rules (doc 30 §1.4) — 120 Oran Berries are two, three Power
     * Bands are three. Shown because the bag's cap is counted in slots, so a
     * row's "×120" alone no longer tells a player what it is costing them.
     */
    protected readonly bag = signal<
        { itemId: string; name: string; qty: number; stacks: number; stickyQty: number }[]
    >([]);
    protected readonly storage = signal<
        { itemId: string; name: string; qty: number; stacks: number }[]
    >([]);
    protected readonly locked = signal<{ itemId: string; name: string; lockedQty: number }[]>([]);
    protected readonly used = signal(0);
    protected readonly cap = signal(0);
    protected readonly notice = signal('');
    protected readonly hovered = signal<string | null>(null);

    /**
     * One list, stored items then the locked bin. The bin used to be its own
     * `<ul>` under its own heading; windowed, that would have cost a third
     * 44px rail for a list that is empty on most saves. It is a flag on the
     * row instead, and the row says "🔒 Locked" in words.
     */
    protected readonly vaultRows = computed<VaultRow[]>(() => [
        ...this.storage().map(row => ({ ...row, locked: false })),
        ...this.locked().map(row => ({
            itemId: row.itemId,
            name: row.name,
            qty: row.lockedQty,
            stacks: 1,
            locked: true,
        })),
    ]);

    protected readonly lockedCount = computed(() =>
        this.locked().reduce((sum, row) => sum + row.lockedQty, 0),
    );

    protected readonly infoText = computed(() => {
        const key = this.hovered();
        if (!key) return 'Move the cursor over an item for details.';
        return describeItem(key);
    });

    constructor() {
        void this.refresh();
    }

    /**
     * Mouse hover moves the cursor and previews the item; a TAP does neither
     * (doc 29 §3.4). `pointerenter` fires for touch too, and a phantom
     * hover-preview before the tap's own activation is exactly the
     * double-fire that gate exists to stop.
     */
    protected hoverRow(
        event: PointerEvent,
        list: CursorPointer,
        index: number,
        itemId: string,
    ): void {
        if (event.pointerType !== 'mouse') return;
        this.hovered.set(itemId);
        list.pointTo(index);
    }

    protected async deposit(itemId: string): Promise<void> {
        const row = this.bag().find(r => r.itemId === itemId);
        // Stuck copies can't be handed over (doc 30 §1.4). Said in Kangaskhan's
        // own voice rather than with the vault-full line, which would be a lie.
        if (row && row.qty - row.stickyQty <= 0) {
            this.notice.set(this.trans.instant('story.bag.sticky.cantDeposit'));
            return;
        }
        const moved = await this.save.depositToStorage(itemId, 1);
        this.notice.set(
            moved
                ? `Stored 1 ${this.itemName(itemId)}.`
                : 'Kangaskhan: “The vault is full, dear! Rank up for more room.”',
        );
        if (moved) this.sync.markDirty();
        await this.refresh();
    }

    /** One word for the sticky state, beside the 🔒 marker. */
    protected stickyMark(): string {
        return this.trans.instant('story.bag.sticky.marker');
    }

    protected depositLabel(row: { name: string; qty: number; stickyQty: number }): string {
        return row.qty - row.stickyQty <= 0
            ? `${row.name} — ${this.stickyMark()}, cannot be deposited`
            : `Deposit one ${row.name}`;
    }

    protected withdrawLabel(row: VaultRow): string {
        return row.locked ? `Withdraw one locked ${row.name}` : `Withdraw one ${row.name}`;
    }

    /** One vault row's Withdraw — the locked bin takes the other route. */
    protected async takeBack(row: VaultRow): Promise<void> {
        await (row.locked ? this.withdrawLocked(row.itemId) : this.withdraw(row.itemId));
    }

    protected async withdraw(itemId: string): Promise<void> {
        await this.withdrawing(itemId, () => this.save.withdrawFromStorage(itemId, 1), `Took back 1 ${this.itemName(itemId)}.`);
    }

    protected async withdrawLocked(itemId: string): Promise<void> {
        await this.withdrawing(
            itemId,
            () => this.save.withdrawLockedFromStorage(itemId, 1),
            `Claimed 1 ${this.itemName(itemId)} from the locked deliveries.`,
        );
    }

    /**
     * A withdrawal the bag has no slot for OFFERS the make-room panel
     * instead of refusing (owner, 2026-09-12): "your bag is full" was a
     * dead end at the one counter whose whole job is moving items about,
     * and the locked bin in particular could only be emptied through here.
     * One retry after the panel — if they made no room, the refusal stands
     * and says so.
     */
    private async withdrawing(
        itemId: string,
        take: () => Promise<boolean>,
        success: string,
    ): Promise<void> {
        let moved = await take();
        if (!moved && (await this.grants.offerRoomFor(itemId, 1, 'storage'))) {
            moved = await take();
        }
        this.notice.set(moved ? success : 'Kangaskhan: “Your bag has no free slot for that, dear!”');
        if (moved) this.sync.markDirty();
        await this.refresh();
    }

    private itemName(itemId: string): string {
        return ITEM_CONFIGS[itemId]?.name ?? itemId;
    }

    private async refresh(): Promise<void> {
        // Rebalance the locked bin first: pre-v1 over-cap saves demote their
        // excess, and freed vault space promotes waiting deliveries.
        await this.save.normalizeStorageOverflow();
        const toRow = (entry: { itemId: string; qty: number }) => ({
            itemId: entry.itemId,
            name: this.itemName(entry.itemId),
            qty: entry.qty,
            stacks: slotsForQty(entry.itemId, entry.qty),
        });
        this.bag.set(
            (await this.save.getBag()).map(entry => ({
                ...toRow(entry),
                // Sticky and clean copies never share a stack, so the slot
                // cost is the two halves added, not the whole
                stacks:
                    slotsForQty(entry.itemId, entry.qty - entry.stickyQty) +
                    slotsForQty(entry.itemId, entry.stickyQty),
                stickyQty: entry.stickyQty,
            })),
        );
        const stored = await this.save.getStorage();
        this.storage.set(stored.filter(s => s.qty > 0).map(toRow));
        this.locked.set(
            stored
                .filter(s => s.lockedQty > 0)
                .map(s => ({
                    itemId: s.itemId,
                    name: this.itemName(s.itemId),
                    lockedQty: s.lockedQty,
                })),
        );
        const usage = await this.save.getStorageUsage();
        this.used.set(usage.used);
        this.cap.set(usage.cap);
    }
}
