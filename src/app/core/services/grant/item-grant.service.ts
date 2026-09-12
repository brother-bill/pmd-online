import { Injectable, inject } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { SaveService } from '../save/save.service';
import { DialogService } from '../dialog/dialog.service';
import { PendingGrantStore } from './pending-grant.store';
import { grantDestination, readGrantSpace } from './grant-space';
import {
    MakeRoomDialogComponent,
    type MakeRoomData,
    type MakeRoomResult,
} from '../../../shared/components/dialog/make-room-dialog/make-room-dialog.component';

/**
 * - `bag` / `storage` — delivered, and where.
 * - `declined`        — the player chose to leave it behind.
 * - `pending`         — no room and nobody asked (or the player closed the
 *                       panel without deciding). Still owed; the next drain
 *                       offers it again.
 * - `already-granted` — this grant id was settled before. The reason the
 *                       whole ledger exists.
 */
export type GrantResult = 'bag' | 'storage' | 'declined' | 'pending' | 'already-granted';

export interface GrantRequest {
    /**
     * Deterministic, minted from the event that owes the item:
     * `mission:<docId>:reward`, `rank:4:friend_bow`, `clear:<dungeonId>:item`.
     * Same event → same id → one delivery, however many times it fires.
     */
    id: string;
    itemId: string;
    qty?: number;
    /** `story.grant.from.*` suffix shown in the make-room panel. */
    source?: string;
    /**
     * May this call stop and ask the player to make room? Default false.
     * Only pass true where a modal is safe to open — NOT from a Phaser
     * run-end teardown, which is already on its way to the results dialog.
     */
    interactive?: boolean;
}

/**
 * Forced item grants: rewards the player is handed rather than picking up.
 *
 * Two problems, one mechanism.
 *
 * 1. THE DEAD END (owner playtest 2026-09-12). Bag full, storage full, and
 *    a mission reward inside a cutscene that cannot be skipped: there was
 *    nowhere for the item to go and no way to make room. Grants used to
 *    call `addToBag` with the cap suppressed ("reward grants bypass the cap
 *    so earned items are never silently lost"), which traded a dead end for
 *    a bag that quietly grew past its rank. Now a grant that fits is placed
 *    silently, and a grant that does not stops and offers the make-room
 *    panel — discard something, or leave the item behind, out loud.
 *
 * 2. EXACTLY-ONCE. Every pay-once bound in the save is recorded BEFORE the
 *    item is credited (`status: 'claimed'`, the coin-flip row, `markCleared`),
 *    so a reload in the gap lost the reward with the ledger insisting it had
 *    been paid; and a confirm-spammer could re-enter a flow before the first
 *    write landed. So the grant itself is now the durable record:
 *      - `PendingGrantStore.enqueue` inserts under the grant id. A second
 *        press finds the row instead of minting a reward; a settled row is
 *        refused outright.
 *      - `settle()` flips queued → settled and returns false if it lost the
 *        race, so only one caller ever credits.
 *      - an in-flight map collapses concurrent calls for one id onto one
 *        promise, so the spam case never even reaches the database.
 *    A reload between the ledger write and the placement leaves the row
 *    QUEUED: the next drain re-offers it. Nothing is lost, nothing doubles.
 *
 *    The remaining window — a tab dying BETWEEN the item write and the
 *    settle, two IndexedDB transactions with no way to join them — is the
 *    one place where guessing costs a duplicate one way and the reward the
 *    other. So the row is claimed first with the stack size the destination
 *    should read afterwards (`markDelivering`), and `resumeInterrupted`
 *    reads the stack rather than guessing. Nothing else can have moved it:
 *    the page was dead, and the drain runs before any gameplay.
 *
 * The cutscene guarantee: no code path here blocks on space that cannot be
 * made. The panel always offers "leave it behind", closing it resolves to
 * `pending` rather than hanging, and a non-interactive grant returns
 * immediately with the item still owed.
 */
@Injectable({ providedIn: 'root' })
export class ItemGrantService {
    private readonly store = inject(PendingGrantStore);
    private readonly save = inject(SaveService);
    private readonly dialogService = inject(DialogService);

    /**
     * One promise per grant id for as long as it is being delivered. This is
     * the confirm-spam guard: the second press awaits the first delivery
     * instead of starting its own.
     */
    private readonly inFlight = new Map<string, Promise<GrantResult>>();

    /** Set while a make-room panel is open — only ever one at a time. */
    private asking = false;

    /**
     * Owe the player an item, then deliver it if it fits (or if the caller
     * allows the interruption, ask them to make room).
     */
    grant(request: GrantRequest): Promise<GrantResult> {
        const running = this.inFlight.get(request.id);
        if (running) return running;
        const started = this.run(request).finally(() => this.inFlight.delete(request.id));
        this.inFlight.set(request.id, started);
        return started;
    }

    /**
     * Work through everything still owed. Called at the points where a modal
     * is safe and the player has agency — hub entry, the board after a
     * claim — which is also how a grant queued from a Phaser teardown, or
     * stranded by a reload, finally lands.
     *
     * Stops at the first grant the player leaves undecided: re-asking about
     * the next one when they just closed the last panel is nagging, and the
     * queue keeps until the next visit either way.
     */
    async drain(opts: { interactive?: boolean } = {}): Promise<void> {
        for (const owed of await this.store.queued()) {
            const result = await this.grant({
                id: owed.id,
                itemId: owed.itemId,
                qty: owed.qty,
                source: owed.source,
                interactive: opts.interactive,
            });
            if (result === 'pending') break;
        }
    }

    /** How many grants are still owed (test hook / debug overlay). */
    async owedCount(): Promise<number> {
        return (await this.store.queued()).length;
    }

    private async run(request: GrantRequest): Promise<GrantResult> {
        const qty = Math.max(1, Math.floor(request.qty ?? 1));
        // The ledger write comes FIRST and is the once-bound: past this
        // line the item is owed even if the tab dies on the next statement.
        const queued = await this.store.enqueue({
            id: request.id,
            itemId: request.itemId,
            qty,
            source: request.source,
        });
        if (queued === 'settled') return 'already-granted';

        // A row left mid-delivery by a dead tab: resolve which side of the
        // item write it died on before touching anything.
        const resumed = await this.resumeInterrupted(request.id);
        if (resumed) return resumed;

        const placed = await this.place(request.id, request.itemId, qty);
        if (placed) return (await this.store.settle(request.id, placed)) ? placed : 'already-granted';

        if (!request.interactive || this.asking) return 'pending';

        const choice = await this.askForRoom(request.itemId, qty, request.source);
        if (choice === 'decline') {
            return (await this.store.settle(request.id, 'declined')) ? 'declined' : 'already-granted';
        }
        if (choice !== 'take') return 'pending';

        // Re-read rather than trusting the panel: the player may have closed
        // it on a state their last discard did not actually reach.
        const retried = await this.place(request.id, request.itemId, qty);
        if (!retried) return 'pending';
        return (await this.store.settle(request.id, retried)) ? retried : 'already-granted';
    }

    /**
     * Bag first (it is where a prize is looked for), storage second.
     *
     * The row is claimed with the expected post-write stack size BEFORE the
     * item is written, so a tab that dies between the two writes leaves
     * behind a fact rather than a guess — see `resumeInterrupted`.
     */
    private async place(
        id: string,
        itemId: string,
        qty: number,
    ): Promise<'bag' | 'storage' | null> {
        const destination = grantDestination(await readGrantSpace(this.save, itemId), qty);
        if (!destination) return null;
        const before = await this.stackAt(destination, itemId);
        // Another tab already owns this row — only one of us may credit.
        if (!(await this.store.markDelivering(id, destination, before + qty))) return null;
        const written =
            destination === 'bag'
                ? await this.save.addToBag(itemId, qty, { enforceCap: true })
                : await this.save.storeGranted(itemId, qty);
        if (!written) {
            await this.store.requeue(id);
            return null;
        }
        return destination;
    }

    /**
     * Settle or retry a row the last session died in the middle of.
     *
     * Nothing else can have moved the destination stack — the page was dead,
     * and the drain runs before any gameplay — so the stack reaching
     * `expectQty` is proof the item write landed, and falling short is proof
     * it did not. Returns null when there is nothing to resume.
     */
    private async resumeInterrupted(id: string): Promise<GrantResult | null> {
        const row = await this.store.get(id);
        if (row?.status !== 'delivering') return null;
        const destination = row.outcome === 'storage' ? 'storage' : 'bag';
        const landed = (await this.stackAt(destination, row.itemId)) >= (row.expectQty ?? 0);
        if (!landed) {
            await this.store.requeue(id);
            return null;
        }
        return (await this.store.settle(id, destination)) ? destination : 'already-granted';
    }

    /** Current stack size for one item on one side, 0 when absent. */
    private async stackAt(destination: 'bag' | 'storage', itemId: string): Promise<number> {
        const rows =
            destination === 'bag' ? await this.save.getBag() : await this.save.getStorage();
        return rows.find(row => row.itemId === itemId)?.qty ?? 0;
    }

    private async askForRoom(
        itemId: string,
        qty: number,
        source?: string,
    ): Promise<MakeRoomResult> {
        this.asking = true;
        try {
            const ref = this.dialogService.open<MakeRoomDialogComponent, MakeRoomData>(
                MakeRoomDialogComponent,
                { data: { itemId, qty, source } },
            );
            // DialogService types `closed` as the component; it emits the
            // MakeRoomResult (undefined when the panel was dismissed).
            return (await firstValueFrom(ref.closed)) as unknown as MakeRoomResult;
        } finally {
            this.asking = false;
        }
    }
}
