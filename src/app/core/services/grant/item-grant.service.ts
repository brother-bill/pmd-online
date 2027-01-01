import { Injectable, inject } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { SaveService } from '../save/save.service';
import { DialogService } from '../dialog/dialog.service';
import { DatabaseService, tutorialSkipGrantOwner } from '../database/database.service';
import { PmdAuthService } from '../auth/pmd-auth.service';
import { PendingGrantStore } from './pending-grant.store';
import { BALANCE } from '../../../shared/config/balance.config';
import { grantDestination, landedAt, readGrantSpace, type GrantSplit } from './grant-space';
import { OLD_GOLD_GIFT, oldGoldGiftState, rankQuestFlag } from '../../../shared/lib/rank/rank-rewards';
import type { PmdPendingGrant } from '../database/database.service';
import {
    MakeRoomDialogComponent,
    type MakeRoomData,
    type MakeRoomIncoming,
    type MakeRoomResult,
} from '../../../shared/components/dialog/make-room-dialog/make-room-dialog.component';

/**
 * - `bag` / `storage` — delivered, and where. With bag limits on (doc 104 §7)
 *                       a delivery can be in both, and answers `storage`.
 * - `declined`        — the player chose to leave it behind.
 * - `pending`         — no room for some of it and nobody asked (or the player closed the
 *                       panel without deciding). Still owed; the next drain
 *                       offers it again.
 * - `already-granted` — this grant id was settled before. The reason the
 *                       whole ledger exists.
 */
export type GrantResult = 'bag' | 'storage' | 'declined' | 'pending' | 'already-granted';

/** One request's answer, with the copies this call placed on each side. */
interface GrantDelivery {
    result: GrantResult;
    toBag: number;
    toStorage: number;
}

/**
 * What a drain just placed of one owed item, and where — for a "it arrived"
 * line. A grant divided between the bag and storage is one entry for each.
 */
export interface DeliveredGrant {
    id: string;
    itemId: string;
    qty: number;
    destination: 'bag' | 'storage';
}

export interface GrantRequest {
    /**
     * Deterministic, minted from the event that owes the item:
     * `mission:<docId>:reward`, `rank:3:power_band`, `clear:<dungeonId>:item`.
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
    /**
     * Is this asked for again on every visit, for good (a prize wall handing
     * over what it says was bought)? The ledger forgets a settled row after
     * `PendingGrantStore.TOMBSTONE_LIMIT` more and is this device's alone, so
     * the save itself notes that it was given (`givenFlag`).
     */
    everyVisit?: boolean;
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
    private readonly db = inject(DatabaseService);
    private readonly auth = inject(PmdAuthService);
    private readonly store = inject(PendingGrantStore);
    private readonly save = inject(SaveService);
    private readonly dialogService = inject(DialogService);

    /**
     * One promise per grant id for as long as it is being delivered. This is
     * the confirm-spam guard: the second press awaits the first delivery
     * instead of starting its own.
     */
    private readonly inFlight = new Map<string, Promise<GrantDelivery>>();

    /** Set while a make-room panel is open — only ever one at a time. */
    private asking = false;

    /**
     * Owe the player an item, then deliver it if it fits (or if the caller
     * allows the interruption, ask them to make room).
     */
    async grant(request: GrantRequest): Promise<GrantResult> {
        return (await this.deliver(request)).result;
    }

    private deliver(request: GrantRequest): Promise<GrantDelivery> {
        const generation = this.db.saveGeneration, account = this.auth.accountVersion, signedIn = this.auth.isSignedIn();
        const key = tutorialSkipGrantOwner(request.id) === null ? request.id : `${generation}:${account}:${signedIn}:${request.id}`;
        const running = this.inFlight.get(key);
        if (running) return running;
        const active = () => this.auth.accountVersion === account && this.db.saveGeneration === generation && this.auth.isSignedIn() === signedIn;
        const started = this.run(request, generation, active).finally(() => this.inFlight.delete(key));
        this.inFlight.set(key, started);
        return started;
    }

    /**
     * Work through everything still owed. Called at the points where a modal
     * is safe and the player has agency — hub entry, the board after a
     * claim — which is also how a grant queued from a Phaser teardown, or
     * stranded by a reload, finally lands.
     *
     * Two passes, and the split is the point. The first places everything
     * that fits, silently: the common case must not cost the player a
     * keypress. Only what is genuinely homeless reaches the panel, and it
     * reaches it ALL AT ONCE — a cleared expedition can owe a dozen items,
     * and one panel per item (each freed slot swallowed by the next) would
     * be a worse chore than the bin this replaced.
     *
     * Resolves to what the SILENT pass placed, so a caller that runs it
     * after the player freed a slot (the storage counter) can say what just
     * arrived rather than letting an item appear in the bag unannounced.
     *
     * Storage is rebalanced against its two limits FIRST (doc 57 §5). Hub
     * entry always drains, so this is where a returning save is migrated:
     * furniture that was filling Kangaskhan's limit moves to home storage,
     * the locked copies it was crowding out move back up, and only then is
     * anything owed placed against the room that freed. Gummis a closed tab
     * left between their day's count and this ledger are owed next.
     */
    async drain(opts: { interactive?: boolean } = {}): Promise<DeliveredGrant[]> {
        await this.save.normalizeStorageOverflow();
        await this.save.settleSpareThanks();
        const delivered: DeliveredGrant[] = [];
        for (const owed of await this.deliverable()) {
            const { id, itemId } = owed;
            const placed = await this.deliver({ id, itemId, qty: owed.qty, source: owed.source });
            if (placed.toBag > 0) delivered.push({ id, itemId, qty: placed.toBag, destination: 'bag' });
            if (placed.toStorage > 0) delivered.push({ id, itemId, qty: placed.toStorage, destination: 'storage' });
        }
        await this.oldGoldGiftToQuest();
        if (opts.interactive) await this.resolveHomeless();
        return delivered;
    }

    /**
     * Everything owed to the save now open. That is every queued row but
     * Gold's old Friend Bow (`OLD_GOLD_GIFT`) on a save it is not for: one
     * whose quest pays the bow, where the row is closed here, or one that has
     * not reached Gold, where it waits.
     */
    private async deliverable(): Promise<PmdPendingGrant[]> {
        const rows = await this.store.queued();
        if (!rows.some(row => row.id === OLD_GOLD_GIFT.grantId)) return rows;
        const active = this.sameSave();
        const state = oldGoldGiftState(await this.save.getProfile());
        if (state === 'owed' || !active()) return rows;
        if (state === 'replaced') await this.closeOldGoldGift(active);
        return rows.filter(row => row.id !== OLD_GOLD_GIFT.grantId);
    }

    /**
     * An old Gold gift neither the bag nor storage has room for becomes the
     * quest that pays the same bow. The ledger row stays on this device; the
     * quest is part of the save and goes where it goes. The flag is written
     * first, so a tab that dies in between closes the row on the next drain
     * (`deliverable`) rather than paying twice.
     */
    private async oldGoldGiftToQuest(): Promise<void> {
        const active = this.sameSave();
        if ((await this.store.get(OLD_GOLD_GIFT.grantId))?.status !== 'queued') return;
        if (oldGoldGiftState(await this.save.getProfile()) !== 'owed' || !active()) return;
        await this.save.setStoryFlag(rankQuestFlag(OLD_GOLD_GIFT.questId));
        await this.closeOldGoldGift(active);
    }

    /** Close the row unpaid, unless a dead tab had already placed the item. */
    private async closeOldGoldGift(active: () => boolean): Promise<void> {
        if (await this.resumeInterrupted(OLD_GOLD_GIFT.grantId, active)) return;
        await this.store.settle(OLD_GOLD_GIFT.grantId, 'declined', active);
    }

    /** Is the save open now still the one open when this was called? */
    private sameSave(): () => boolean {
        const generation = this.db.saveGeneration, account = this.auth.accountVersion, signedIn = this.auth.isSignedIn();
        return () => this.db.saveGeneration === generation && this.auth.accountVersion === account && this.auth.isSignedIn() === signedIn;
    }

    /**
     * Show everything still homeless in ONE panel, then honour the answer.
     *
     * Deliberately does NOT go back through `grant()`: `run()` calls this
     * while it is itself the in-flight promise for its own id, and awaiting
     * that promise from inside it would deadlock. Placement here is a
     * direct `place()` + `settle()`, which is safe because `markDelivering`
     * is the CAS — a row another caller already claimed simply refuses.
     */
    private async resolveHomeless(): Promise<void> {
        if (this.asking) return;
        const generation = this.db.saveGeneration, account = this.auth.accountVersion, signedIn = this.auth.isSignedIn();
        const active = () => this.db.saveGeneration === generation && this.auth.accountVersion === account && this.auth.isSignedIn() === signedIn;
        const homeless = await this.deliverable();
        if (homeless.length === 0) return;

        const choice = await this.askForRoom(
            homeless.map(owed => ({
                key: owed.id,
                itemId: owed.itemId,
                qty: owed.qty,
                source: owed.source,
            })),
        );
        // Dismissed without answering: everything stays owed, and the next
        // safe point asks again. Nothing is lost by walking away.
        if (!choice) return;

        for (const key of choice.declined) {
            if (!active()) continue;
            await this.store.settle(key, 'declined', active);
        }
        // Whatever the player made room for lands now; anything still
        // homeless stays owed rather than being quietly binned.
        for (const owed of await this.deliverable()) {
            if (!active()) continue;
            if (this.splits(owed.id)) {
                await this.save.deliverGrant(owed.id, generation, active);
                continue;
            }
            const placed = await this.place(owed.id, owed.itemId, owed.qty, generation, active);
            if (placed) await this.store.settle(owed.id, placed, active);
        }
    }

    /**
     * Offer the make-room panel for an item the CALLER will place itself —
     * a shop purchase, a Kangaskhan withdrawal, an unequip. Those repeat, so
     * they have no once-ever id to settle against and must not enter the
     * ledger; they only need the same chance to clear space. Resolves true
     * when the player made room and still wants it.
     */
    async offerRoomFor(itemId: string, qty: number, source: string): Promise<boolean> {
        if (this.asking) return false;
        const key = `offer:${itemId}`;
        const choice = await this.askForRoom([{ key, itemId, qty, source }]);
        if (!choice || choice.declined.includes(key)) return false;
        return grantDestination(await readGrantSpace(this.save), itemId, qty) !== null;
    }

    /** How many grants are still owed (test hook / debug overlay). */
    async owedCount(): Promise<number> {
        return (await this.store.queued()).length;
    }

    /** How a grant id was settled, or null while it is owed (or unknown). */
    async outcomeOf(id: string): Promise<GrantResult | null> {
        const row = await this.store.get(id);
        return row?.status === 'settled' ? (row.outcome ?? null) : null;
    }

    /**
     * Everything still owed, oldest first — what a station shows as "held
     * for you" (the pond's Whiscash notice) so an owed item is never just
     * absent from the bag with nothing saying where it went.
     */
    async owed(): Promise<{ id: string; itemId: string; qty: number; source?: string }[]> {
        return (await this.store.queued()).map(row => ({
            id: row.id,
            itemId: row.itemId,
            qty: row.qty,
            ...(row.source ? { source: row.source } : {}),
        }));
    }

    /**
     * Whether this grant may be divided between the bag and storage: every one
     * but the tutorial skip's, which the save service places whole.
     */
    private splits(id: string): boolean {
        return BALANCE.bagLimits.enabled && tutorialSkipGrantOwner(id) === null;
    }

    private async run(request: GrantRequest, generation: number, active: () => boolean): Promise<GrantDelivery> {
        const qty = Math.max(1, Math.floor(request.qty ?? 1));
        const placedNow: Pick<GrantSplit, 'toBag' | 'toStorage'> = { toBag: 0, toStorage: 0 };
        const answer = (result: GrantResult): GrantDelivery => ({ result, ...placedNow });
        const whole = (result: GrantResult): GrantDelivery => ({
            result,
            toBag: result === 'bag' ? qty : 0,
            toStorage: result === 'storage' ? qty : 0,
        });
        // Every write below is for the save this grant was owed in. A reset
        // or restore since (`saveGeneration`) means that save is gone: write
        // nothing into the one that replaced it (a won run's teardown kept
        // patching its haul rows into a wiped save, RxError CONFLICT).
        if (!active()) return answer('pending');
        // The ledger write comes FIRST and is the once-bound: past this
        // line the item is owed even if the tab dies on the next statement.
        const queued = await this.store.enqueue({
            id: request.id,
            itemId: request.itemId,
            qty,
            source: request.source,
        }, active);
        if (!active()) return answer('pending');
        // After the row, so a tab closed in between still owes it
        if (request.everyVisit) await this.save.noteGiven(request.id, active);
        if (!active()) return answer('pending');
        if (queued === 'settled') return answer('already-granted');

        if (tutorialSkipGrantOwner(request.id) !== null) {
            if (!active()) return answer('pending');
            const placed = await this.save.deliverTutorialSkipGrant(request.id, generation, active);
            if (placed) return whole(placed);
            if (request.interactive && active()) await this.resolveHomeless();
            return whole(await this.settledOutcome(request.id));
        }

        // A row left mid-delivery by a dead tab: resolve which side of the
        // item write it died on before touching anything.
        const resumed = await this.resumeInterrupted(request.id, active);
        if (resumed) return whole(resumed);

        if (this.splits(request.id)) {
            const split = await this.save.deliverGrant(request.id, generation, active);
            if (split) Object.assign(placedNow, { toBag: split.toBag, toStorage: split.toStorage });
            if (!active()) return answer('pending');
            const landed = split && landedAt(split);
            if (landed) return answer(landed);
        } else {
            const placed = await this.place(request.id, request.itemId, qty, generation, active);
            if (!active()) return answer('pending');
            if (placed) return (await this.store.settle(request.id, placed, active)) ? whole(placed) : answer('already-granted');
        }

        // No room, or not for all of it. The rest is owed and stays owed; the
        // panel is opened by `drain`, which can show the whole arrival at once
        // rather than ambushing the player once per item.
        if (!request.interactive) return answer('pending');
        await this.resolveHomeless();
        const outcome = await this.settledOutcome(request.id);
        return this.splits(request.id) ? answer(outcome) : whole(outcome);
    }

    /** How a row was settled, `pending` while it is still owed. */
    private async settledOutcome(id: string): Promise<GrantResult> {
        const row = await this.store.get(id);
        return row?.status === 'settled' ? (row.outcome ?? 'pending') : 'pending';
    }

    /**
     * Bag first (it is where a prize is looked for), storage second —
     * except a base item (furniture, material, tool), which tries home
     * storage first (`grantDestination`, doc 53 §1.5).
     *
     * The row is claimed with the expected post-write stack size BEFORE the
     * item is written, so a tab that dies between the two writes leaves
     * behind a fact rather than a guess — see `resumeInterrupted`.
     *
     * Whole, to one side: with bag limits on `SaveService.deliverGrant` places
     * a grant instead.
     */
    private async place(
        id: string,
        itemId: string,
        qty: number,
        generation = this.db.saveGeneration, active: () => boolean = () => true,
    ): Promise<'bag' | 'storage' | null> {
        if (tutorialSkipGrantOwner(id) !== null) {
            return this.save.deliverTutorialSkipGrant(id, generation, active);
        }
        const space = await readGrantSpace(this.save);
        const destination = grantDestination(space, itemId, qty);
        if (!destination) return null;
        const before = await this.stackAt(destination, itemId);
        // Another tab already owns this row — only one of us may credit.
        if (!(await this.store.markDelivering(id, destination, before + qty, active))) return null;
        // Checked in the same tick as the item write starts, which captures
        // the save it writes to: a reset after this refuses that write.
        if (!active()) return null;
        const written =
            destination === 'bag'
                ? await this.save.addToBag(itemId, qty, { enforceCap: true })
                : await this.save.storeGranted(itemId, qty);
        if (!written) {
            await this.store.requeue(id, active);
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
    private async resumeInterrupted(id: string, active: () => boolean = () => true): Promise<GrantResult | null> {
        const row = await this.store.get(id);
        if (row?.status !== 'delivering') return null;
        const destination = row.outcome === 'storage' ? 'storage' : 'bag';
        const landed = (await this.stackAt(destination, row.itemId)) >= (row.expectQty ?? 0);
        if (!active()) return 'pending';
        if (!landed) {
            await this.store.requeue(id, active);
            return null;
        }
        return (await this.store.settle(id, destination, active)) ? destination : 'already-granted';
    }

    /** Current stack size for one item on one side, 0 when absent; a piece the player is no longer shown counts. */
    private async stackAt(destination: 'bag' | 'storage', itemId: string): Promise<number> {
        const rows =
            destination === 'bag' ? await this.save.getBag({ converted: true }) : await this.save.getStorage({ converted: true });
        return rows.find(row => row.itemId === itemId)?.qty ?? 0;
    }

    private async askForRoom(incoming: MakeRoomIncoming[]): Promise<MakeRoomResult> {
        this.asking = true;
        try {
            const ref = this.dialogService.open<
                MakeRoomDialogComponent,
                MakeRoomData,
                MakeRoomResult
            >(MakeRoomDialogComponent, { data: { incoming } });
            // undefined when the panel was dismissed
            return await firstValueFrom(ref.closed);
        } finally {
            this.asking = false;
        }
    }
}
