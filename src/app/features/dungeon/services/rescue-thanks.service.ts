import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import {
    PendingRescueThanksResponseSchema,
    RESCUE_THANKS_POKE_CAP,
    RescueThanksReceiptResponseSchema,
    RescueThanksReceiptSchema,
    pmdRescue,
} from '@singularity/pmd-contracts';
import { isRescueGiftItem } from '../../../shared/lib/items/rescue-gift';
import type {
    RescueThanks,
    RescueThanksGift,
    RescueThanksJournal,
    RescueThanksReceipt,
} from '@singularity/pmd-contracts';
import { TranslationService } from '@singularity/ngx-utils';
import { getItemDef, POKE_MONEY_ITEM_ID } from '../../../shared/config/item-registry';
import { itemNameText } from '../../../shared/lib/items/item-name';
import {
    checkedEntry,
    queuedReceipt,
    readThanksJournal,
    receiveKey,
    sendEntryFor,
    sendIntent,
    sendKey,
    thanksGrantId,
    uncollectedReceipts,
    unfinishedSends,
    withEntry,
    withoutSend,
    withoutSettled,
} from '../lib/rescue-thanks/rescue-thanks-journal';
import type { ReceiveEntry, SendEntry } from '../lib/rescue-thanks/rescue-thanks-journal';
import {
    RescueRewardDialogComponent,
    type RescueRewardData,
    type RescueRewardResult,
} from '../ui/dialog/rescue-reward-dialog/rescue-reward-dialog.component';
import { PmdAuthService } from '../../../core/services/auth/pmd-auth.service';
import { DatabaseService } from '../../../core/services/database/database.service';
import type { PmdProfile } from '../../../core/services/database/database.service';
import { DialogService } from '../../../core/services/dialog/dialog.service';
import { ServerClock } from '../../../core/services/clock/server-clock.service';
import { BALANCE } from '../../../shared/config/balance.config';
import { CrashReportService } from '../../../core/services/crash-report/crash-report.service';
import { ItemGrantService } from '../../../core/services/grant/item-grant.service';
import { ACCOUNT_RESTRICTION } from '../../../core/services/online/account-restriction';
import { PartyGoodsService } from '../../../core/services/party-goods/party-goods.service';
import { SaveService } from '../../../core/services/save/save.service';
import { RewardSceneService } from '../../story/services/reward-scene.service';
import { SyncService } from '../../../core/services/sync/sync.service';
import { pmdCall, type PmdCallSend } from '../../../shared/lib/http/pmd-call';
import { pmdRouteSend } from '../../../shared/lib/http/pmd-route';
import type { PmdRequestResult, PmdResponseSchema } from '../../../shared/lib/http/pmd-request';
import { RESCUE_REQUEST_TIMEOUT_MS } from './rescue.service';

import type { RescueThanksRefusal, RescueThanksSendOutcome } from '../lib/rescue-thanks/rescue-thanks-outcome';

export type { RescueThanksRefusal, RescueThanksSendOutcome } from '../lib/rescue-thanks/rescue-thanks-outcome';

const REFUSALS: readonly RescueThanksRefusal[] = ['already-thanked', 'bad-gift', 'not-rescued', 'not-your-job', 'frozen'];

/** A journal change, plus a purse or bank change that has to land in the same write. */
interface JournalWrite<T> {
    journal?: RescueThanksJournal;
    money?: number;
    bankMoney?: number;
    result: T;
}

/**
 * Where an item gift's one copy is taken from, as `itemDebit.bagRowId`
 * records it: the item id for the bag (the row's own key, as before),
 * `storage:<item>` for Kangaskhan storage. The journal is this client's own,
 * and no item id has a colon in it.
 */
const STORAGE_ROW = 'storage:';

/** The copies of each giftable item the player can give: bag (unstuck) and storage. */
export function giftableItems(
    bag: readonly { itemId: string; qty: number; stickyQty: number }[],
    storage: readonly { itemId: string; qty: number }[],
): { itemId: string; bag: number; storage: number }[] {
    const rows = new Map<string, { itemId: string; bag: number; storage: number }>();
    const row = (itemId: string) => rows.get(itemId) ?? rows.set(itemId, { itemId, bag: 0, storage: 0 }).get(itemId)!;
    for (const entry of bag) {
        if (entry.qty - entry.stickyQty > 0 && isRescueGiftItem(entry.itemId)) row(entry.itemId).bag += entry.qty - entry.stickyQty;
    }
    for (const entry of storage) {
        if (entry.qty > 0 && isRescueGiftItem(entry.itemId)) row(entry.itemId).storage += entry.qty;
    }
    return [...rows.values()];
}

/** The code a refusal names, from `{ code }` (or an older `{ message }`). */
function refusalOf(body: unknown): RescueThanksRefusal | null {
    if (!body || typeof body !== 'object') return null;
    const error = body as { code?: unknown; message?: unknown };
    for (const value of [error.code, error.message]) {
        const code = REFUSALS.find(refusal => refusal === value);
        if (code) return code;
    }
    return null;
}

/**
 * Rescue thank-yous (#2027; owner decision 2026-10-13: the gift is picked
 * AFTER the rescue, not attached when posting).
 *
 * The rescued player (the SOS poster) picks one item from the bag or
 * storage, or an amount of Poké (purse first, then the Persian Bank) up to
 * `RESCUE_THANKS_POKE_CAP`, and sends it with
 * `POST /pmd/rescues/:id/thanks`; the rescuer's client picks it up from
 * `GET /pmd/rescues/thanks/pending` on its next town visit, adds it, and
 * collects it with `POST /pmd/rescues/thanks/:id/collect`.
 *
 * The server keeps only the ledger. The goods are local, so both halves
 * are journalled on the profile (`rescue-thanks-journal.ts`): a gift is
 * taken from the sender only after the server accepted it, and added to
 * the rescuer once per thanks id however many collects fail.
 *
 * Everything degrades to "nothing happened" when signed out or offline.
 */
@Injectable({ providedIn: 'root' })
export class RescueThanksService {
    private readonly auth = inject(PmdAuthService);
    private readonly db = inject(DatabaseService);
    private readonly save = inject(SaveService);
    private readonly grants = inject(ItemGrantService);
    private readonly goods = inject(PartyGoodsService);
    private readonly restriction = inject(ACCOUNT_RESTRICTION);
    private readonly clock = inject(ServerClock);
    private readonly crashReports = inject(CrashReportService);
    private readonly sync = inject(SyncService);
    private readonly dialogs = inject(DialogService);
    private readonly rewardScene = inject(RewardSceneService);
    private readonly trans = inject(TranslationService);
    /** The thank-you routes, through their route definitions (`pmdRouteSend`). */
    private readonly http = inject(HttpClient);

    // ─── the rescued player's side ───

    /**
     * Offer the thank-you picker for a rescue that just came good, and send
     * what is picked. Opens nothing for a job this save already thanked;
     * an unanswered earlier send is settled instead, so a job never carries
     * two gifts from here. A restricted account is told it can send nothing
     * instead of being shown gifts to pick.
     */
    async offer(jobId: number, rescuerName: string | null, offeredItem: string | null = null): Promise<RescueRewardResult> {
        if (!this.auth.isSignedIn()) return 'skipped';
        const active = this.owner();
        const journal = readThanksJournal((await this.save.getProfile()).rescueThanksJournal);
        if (!journal || !active()) return 'skipped';
        const earlier = sendEntryFor(journal, jobId);
        if (earlier) {
            if (earlier.phase !== 'debited') await this.resumeSend(earlier, active);
            return 'skipped';
        }
        // Everything the player owns at home, not only what is carried (owner
        // 2026-12-02). A rescued team's carried bag is still in the frozen
        // run at this moment (it goes back down with them on Accept &
        // return), and entering a dungeon emptied the home bag into that
        // run, so a picker reading the bag alone was empty for nearly
        // everyone it was shown to.
        const [bag, storage, profile] = await Promise.all([this.save.getBag(), this.save.getStorage(), this.save.getProfile()]);
        if (!active()) return 'skipped';
        const restricted = this.restriction.restricted();
        const options = restricted ? [] : giftableItems(bag, storage).flatMap(row => {
            return getItemDef(row.itemId) ? [{ itemId: row.itemId, name: this.itemName(row.itemId), count: row.bag + row.storage, bag: row.bag, storage: row.storage }] : [];
        });
        const ref = this.dialogs.open<RescueRewardDialogComponent, RescueRewardData, RescueRewardResult>(
            RescueRewardDialogComponent,
            {
                data: {
                    rescuerName,
                    options,
                    money: restricted ? 0 : profile.money,
                    bank: restricted ? 0 : (profile.bankMoney ?? 0),
                    restricted,
                    offered: offeredItem ? this.itemName(offeredItem) : null,
                    pokeCap: RESCUE_THANKS_POKE_CAP,
                    send: gift => this.send(jobId, gift),
                },
                disableClose: true,
            },
        );
        return (await firstValueFrom(ref.closed)) ?? 'skipped';
    }

    /** Send one thank-you for a rescued job. See `RescueThanksSendOutcome`. */
    async send(jobId: number, gift: RescueThanksGift): Promise<RescueThanksSendOutcome> {
        const active = this.owner();
        if (!(await this.owns(gift))) return { kind: 'not-owned' };
        const journal = readThanksJournal((await this.save.getProfile()).rescueThanksJournal);
        if (!journal || !active()) return { kind: 'unavailable' };
        // One gift per job from this save. An earlier send still waiting on
        // its answer may be held by the server, so a second is not started
        // over it; `recoverSends` settles that one.
        const earlier = sendEntryFor(journal, jobId);
        if (earlier) {
            return earlier.phase === 'intent' ? { kind: 'unavailable' } : { kind: 'refused', code: 'already-thanked' };
        }
        const now = new Date().toISOString();
        const entry = checkedEntry(sendIntent(jobId, globalThis.crypto.randomUUID(), gift, now));
        // Written BEFORE the request: the requestId is what recovers a lost answer
        const started = await this.writeJournal(active, current =>
            sendEntryFor(current, jobId)
                ? { result: false }
                : { journal: withEntry(current, entry), result: true },
        false);
        if (!started) return { kind: 'unavailable' };
        return this.post(entry, active);
    }

    /**
     * Finish every send an earlier visit left open: ask the server about an
     * unanswered intent (re-sending it, same requestId, if it never
     * arrived), and take an accepted gift that was never taken. Hub entry.
     */
    async recoverSends(): Promise<void> {
        if (!this.auth.isSignedIn()) return;
        const active = this.owner();
        const journal = readThanksJournal((await this.save.getProfile()).rescueThanksJournal);
        if (!journal) return;
        for (const entry of unfinishedSends(journal)) {
            if (!active()) return;
            await this.resumeSend(entry, active);
        }
    }

    private async resumeSend(entry: SendEntry, active: () => boolean): Promise<RescueThanksSendOutcome> {
        if (entry.phase !== 'intent') {
            await this.debit(entry, active);
            return { kind: 'sent', gift: entry.gift };
        }
        const receipt = await this.receipt(entry.jobId);
        if (receipt === undefined || !active()) return { kind: 'unavailable' };
        if (receipt?.requestId === entry.requestId) return this.accept(entry, receipt.thanksId, active);
        if (receipt) {
            // Another send holds this job (another device): ours never landed
            await this.dropSend(entry, active);
            return { kind: 'refused', code: 'already-thanked' };
        }
        // The server never saw it. Send the same gift again under the same
        // requestId — the player's choice still stands — if it is still theirs.
        if (!(await this.owns(entry.gift))) {
            await this.dropSend(entry, active);
            return { kind: 'not-owned' };
        }
        return this.post(entry, active);
    }

    private async post(entry: SendEntry, active: () => boolean): Promise<RescueThanksSendOutcome> {
        const answer = await this.call(
            pmdRouteSend(this.http, pmdRescue.pmdSendRescueThanks, {
                params: { id: String(entry.jobId) },
                body: { gift: entry.gift, requestId: entry.requestId },
            }),
            RescueThanksReceiptSchema,
        );
        if (!answer || !active()) return { kind: 'unavailable' };
        // An answer that is not our receipt proves nothing either way: keep
        // the intent and let the receipt read settle it next visit.
        if (answer.ok) {
            if (answer.data.requestId !== entry.requestId) return { kind: 'unavailable' };
            return this.accept(entry, answer.data.thanksId, active);
        }
        if (answer.refusal === 'malformed') return { kind: 'unavailable' };
        const code = refusalOf(answer.body);
        if (!code) return { kind: 'unavailable' };
        if (code === 'already-thanked') {
            // Ours, if the first answer was lost and this is the retry
            const receipt = await this.receipt(entry.jobId);
            if (receipt === undefined || !active()) return { kind: 'unavailable' };
            if (receipt?.requestId === entry.requestId) return this.accept(entry, receipt.thanksId, active);
        }
        await this.dropSend(entry, active);
        return { kind: 'refused', code };
    }

    /** The sender receipt: null when the job has none, undefined when unknown. */
    private async receipt(jobId: number): Promise<RescueThanksReceipt | null | undefined> {
        const answer = await this.call(
            pmdRouteSend(this.http, pmdRescue.pmdGetRescueThanksReceipt, { params: { id: String(jobId) } }),
            RescueThanksReceiptResponseSchema,
        );
        return answer?.ok ? answer.data.receipt : undefined;
    }

    private async accept(entry: SendEntry, thanksId: number, active: () => boolean): Promise<RescueThanksSendOutcome> {
        const key = sendKey(entry.jobId, entry.requestId);
        const accepted = await this.writeJournal<SendEntry | null>(active, journal => {
            const current = journal[key];
            if (current?.direction !== 'send') return { result: null };
            if (current.phase !== 'intent') return { result: current };
            const next = checkedEntry({ ...current, phase: 'accepted' as const, thanksId, updatedAt: new Date().toISOString() });
            return { journal: withEntry(journal, next), result: next };
        }, null);
        if (accepted) await this.debit(accepted, active);
        return { kind: 'sent', gift: entry.gift };
    }

    /**
     * Take an accepted gift. Poké is one profile write, debit and journal
     * together. An item is two collections, so the exact stack is recorded
     * first (`debiting` + `itemDebit`) and a later pass reads the stack
     * against it: at `afterQty` the removal landed, at `beforeQty` it did
     * not, and anything else is left alone rather than guessed.
     */
    private async debit(entry: SendEntry, active: () => boolean): Promise<void> {
        const key = sendKey(entry.jobId, entry.requestId);
        const { gift } = entry;
        if (entry.phase === 'debited') return;
        if (gift.kind === 'poke') {
            const debited = await this.writeJournal(active, (journal, profile) => {
                const current = journal[key];
                if (current?.direction !== 'send' || current.phase !== 'accepted') return { result: false };
                const next = checkedEntry({ ...current, phase: 'debited' as const, updatedAt: new Date().toISOString() });
                // The purse first, the rest from the Persian Bank, in the one write.
                const fromPurse = Math.min(Math.max(0, profile.money), gift.amount);
                const bank = Math.max(0, profile.bankMoney ?? 0);
                return {
                    journal: withEntry(journal, next),
                    money: profile.money - fromPurse,
                    ...(fromPurse < gift.amount ? { bankMoney: Math.max(0, bank - (gift.amount - fromPurse)) } : {}),
                    result: true,
                };
            }, false);
            if (debited) this.sync.markDirty();
            return;
        }
        let current = entry;
        if (current.phase === 'accepted') {
            // The bag first, then storage (owner 2026-12-02); the receipt says which.
            const row = (await this.save.getBag()).find(bagRow => bagRow.itemId === gift.itemId);
            const fromBag = !!row && row.qty - row.stickyQty >= 1;
            const stored = fromBag ? undefined : (await this.save.getStorage()).find(entry => entry.itemId === gift.itemId);
            // Gone since it was picked: the entry stays accepted, owed
            if ((!fromBag && (!stored || stored.qty < 1)) || !active()) return;
            const qty = fromBag ? row!.qty : stored!.qty;
            const itemDebit = { bagRowId: fromBag ? gift.itemId : `${STORAGE_ROW}${gift.itemId}`, beforeQty: qty, afterQty: qty - 1 };
            const debiting = await this.writeJournal<SendEntry | null>(active, journal => {
                const stored = journal[key];
                if (stored?.direction !== 'send' || stored.phase !== 'accepted') return { result: null };
                const next = checkedEntry({ ...stored, phase: 'debiting' as const, itemDebit, updatedAt: new Date().toISOString() });
                return { journal: withEntry(journal, next), result: next };
            }, null);
            if (!debiting || !active()) return;
            current = debiting;
            if (!(await this.takeOne(itemDebit.bagRowId, gift.itemId))) return;
        } else if (current.phase === 'debiting' && current.itemDebit) {
            const fromStorage = current.itemDebit.bagRowId.startsWith(STORAGE_ROW);
            const rows = fromStorage ? await this.save.getStorage({ converted: true }) : await this.save.getBag({ converted: true });
            const qty = rows.find(row => row.itemId === gift.itemId)?.qty ?? 0;
            if (!active()) return;
            if (qty === current.itemDebit.beforeQty) {
                if (!(await this.takeOne(current.itemDebit.bagRowId, gift.itemId))) return;
            } else if (qty !== current.itemDebit.afterQty) {
                return;
            }
        } else {
            return;
        }
        const debited = await this.writeJournal(active, journal => {
            const stored = journal[key];
            if (stored?.direction !== 'send' || stored.phase !== 'debiting') return { result: false };
            const next = checkedEntry({ ...stored, phase: 'debited' as const, updatedAt: new Date().toISOString() });
            return { journal: withEntry(journal, next), result: true };
        }, false);
        if (debited) this.sync.markDirty();
    }

    /** Take the gift's one copy from where its receipt says it is. */
    private takeOne(rowId: string, itemId: string): Promise<boolean> {
        return rowId.startsWith(STORAGE_ROW) ? this.save.consumeFromStorage(itemId, 1) : this.save.removeFromBag(itemId, 1);
    }

    private dropSend(entry: SendEntry, active: () => boolean): Promise<void> {
        return this.writeJournal(active, journal => {
            const current = journal[sendKey(entry.jobId, entry.requestId)];
            if (current?.direction !== 'send' || current.phase !== 'intent') return { result: undefined };
            return { journal: withoutSend(journal, current), result: undefined };
        }, undefined);
    }

    /** Is this gift still in the bag (unstuck), storage, the purse or the bank, and allowed? */
    private async owns(gift: RescueThanksGift): Promise<boolean> {
        if (gift.kind === 'poke') {
            if (gift.amount < 1 || gift.amount > RESCUE_THANKS_POKE_CAP) return false;
            const profile = await this.save.getProfile();
            return Math.max(0, profile.money) + Math.max(0, profile.bankMoney ?? 0) >= gift.amount;
        }
        if (!isRescueGiftItem(gift.itemId)) return false;
        const [bag, storage] = await Promise.all([this.save.getBag(), this.save.getStorage()]);
        return giftableItems(bag, storage).some(row => row.itemId === gift.itemId);
    }

    // ─── the rescuer's side ───

    /** Item thank-yous the last `receivePending` left waiting for a day with room. */
    private held = 0;
    /** The game day `announceHeld` last spoke. */
    private heldSaidOn: string | null = null;

    /**
     * Add every pending thank-you to the bag or purse and collect it. Each
     * is added once per thanks id: an entry already `applied` is only
     * collected again, never credited again. Resolves to the thank-yous
     * collected on this pass, which are the ones to announce.
     *
     * An item is held to the day's limit on goods from other players (doc
     * 100 §4.8). One past it waits on the server for the first visit with
     * room again, and `announceHeld` says how many wait.
     */
    async receivePending(): Promise<ReceiveEntry[]> {
        if (!this.auth.isSignedIn()) return [];
        const active = this.owner();
        const answer = await this.call(
            pmdRouteSend(this.http, pmdRescue.pmdListPendingRescueThanks, {}),
            PendingRescueThanksResponseSchema,
        );
        const pending = answer?.ok ? answer.data.thanks : [];
        let held = 0;
        if (pending.length > 0) await this.goods.refresh();
        for (const thanks of pending) {
            if (!active()) return [];
            if ((await this.apply(thanks, active)) === 'held') held++;
        }
        this.held = held;
        if (!active()) return [];
        const journal = readThanksJournal((await this.save.getProfile()).rescueThanksJournal);
        if (!journal) return [];
        const collected: ReceiveEntry[] = [];
        for (const entry of uncollectedReceipts(journal)) {
            if (!active()) break;
            const done = await this.collect(entry, active);
            if (done) collected.push(done);
        }
        await this.pruneSettled(active);
        return collected;
    }

    /**
     * Drop settled receipts past the contract's keep window, so the journal
     * stays bounded. Written only when something goes; no goods move, so
     * the next push carries it (no `markDirty`).
     */
    private pruneSettled(active: () => boolean): Promise<void> {
        return this.writeJournal(active, journal => {
            const kept = withoutSettled(journal, Date.now());
            return kept === journal ? { result: undefined } : { journal: kept, result: undefined };
        }, undefined);
    }

    /** "<fromName> of <teamName> sent you <gift> as thanks", one scene each. */
    async announce(received: readonly ReceiveEntry[]): Promise<void> {
        for (const entry of received) {
            const text = this.text('story.rescue.thanks.received', {
                fromName: entry.fromName,
                teamName: entry.teamName,
                gift: this.giftLabel(entry.gift),
            });
            await this.rewardScene.play({ thankers: [], narration: [text], rewards: [] });
        }
    }

    /** How many thank-yous today's limit is holding back, said once a day. */
    async announceHeld(): Promise<void> {
        const today = this.clock.gameDay();
        if (this.held === 0 || this.heldSaidOn === today) return;
        this.heldSaidOn = today;
        const text = this.text('story.rescue.thanks.held', { max: BALANCE.partyGoods.itemsPerDay, count: this.held });
        await this.rewardScene.play({ thankers: [], narration: [text], rewards: [] });
    }

    /** One gift into the bag or purse, and its entry to `applied`. `held`: today's limit has no room for it. */
    private async apply(thanks: RescueThanks, active: () => boolean): Promise<'held' | undefined> {
        const key = receiveKey(thanks.id);
        const { gift } = thanks;
        // A gift this build cannot place stays pending on the server for a
        // build that can, the Post Vault's rule for an unknown good. So does
        // one no rescue may carry (`isRescueGiftItem`, doc 100 §4.8).
        if (gift.kind === 'poke' ? gift.amount > RESCUE_THANKS_POKE_CAP : !isRescueGiftItem(gift.itemId)) return;
        if (gift.kind === 'poke') {
            const credited = await this.writeJournal(active, (journal, profile) => {
                const current = journal[key];
                if (current && (current.direction !== 'receive' || current.phase !== 'queued')) return { result: false };
                const base = current ?? queuedReceipt(thanks, new Date().toISOString());
                const next = checkedEntry({ ...base, phase: 'applied' as const, updatedAt: new Date().toISOString() });
                return { journal: withEntry(journal, next), money: profile.money + gift.amount, result: true };
            }, false);
            if (credited) {
                await this.noteReceived(thanks, POKE_MONEY_ITEM_ID, gift.amount);
                this.sync.markDirty();
            }
            return;
        }
        // Before the receipt is queued: a queued one is already on its way
        // into the bag, and is finished whatever the day's count says.
        const started = readThanksJournal((await this.save.getProfile()).rescueThanksJournal)?.[key];
        if (!started && this.goods.room() < 1) return 'held';
        const queued = await this.writeJournal(active, journal => {
            const current = journal[key];
            if (current) return { result: current.direction === 'receive' && current.phase === 'queued' };
            return { journal: withEntry(journal, checkedEntry(queuedReceipt(thanks, new Date().toISOString()))), result: true };
        }, false);
        if (!queued || !active()) return;
        // The grant ledger is the item's once-bound; `applied` below is the
        // journal's, so a collect retried after this never reaches here again.
        const grantId = thanksGrantId(thanks.id);
        const placed = await this.grants.grant({ id: grantId, itemId: gift.itemId, source: 'bonus' });
        const destination = placed === 'already-granted' ? await this.grants.outcomeOf(grantId) : placed;
        if (!active()) return;
        if (destination === 'declined') {
            // Left behind at a make-room panel: handed over all the same
            await this.collectCall(thanks.id);
            return;
        }
        // No room yet: still owed by the grant ledger, and collected once it lands
        if (destination !== 'bag' && destination !== 'storage') return;
        const rows = destination === 'bag' ? await this.save.getBag({ converted: true }) : await this.save.getStorage({ converted: true });
        const afterQty = Math.max(1, rows.find(row => row.itemId === gift.itemId)?.qty ?? 0);
        const itemDelivery = { grantId, destination, rowId: gift.itemId, beforeQty: afterQty - 1, afterQty };
        const applied = await this.writeJournal(active, journal => {
            const current = journal[key];
            if (current?.direction !== 'receive' || current.phase !== 'queued') return { result: false };
            const next = checkedEntry({ ...current, phase: 'applied' as const, itemDelivery, updatedAt: new Date().toISOString() });
            return { journal: withEntry(journal, next), result: true };
        }, false);
        if (applied) {
            await this.noteReceived(thanks, gift.itemId, 1);
            this.sync.markDirty();
        }
        return;
    }

    /** List it, and count an item against the day (doc 100 §4.8). A failed write never undoes the gift. */
    private async noteReceived(thanks: RescueThanks, item: string, count: number): Promise<void> {
        await this.goods
            .record([{ how: 'thanks', item, count, from: thanks.teamName || thanks.fromName }])
            .catch(this.crashReports.reportRejection('RescueThanksService.noteReceived'));
    }

    private async collect(entry: ReceiveEntry, active: () => boolean): Promise<ReceiveEntry | null> {
        if (!(await this.collectCall(entry.thanksId)) || !active()) return null;
        const key = receiveKey(entry.thanksId);
        return this.writeJournal<ReceiveEntry | null>(active, journal => {
            const current = journal[key];
            if (current?.direction !== 'receive' || current.phase !== 'applied') return { result: null };
            const next = checkedEntry({ ...current, phase: 'collected' as const, updatedAt: new Date().toISOString() });
            return { journal: withEntry(journal, next), result: next };
        }, null);
    }

    // ─── plumbing ───

    /** Still the save and account this pass started on? */
    private owner(): () => boolean {
        const account = this.auth.accountVersion;
        const generation = this.db.saveGeneration;
        return () => this.auth.accountVersion === account && this.db.saveGeneration === generation;
    }

    /**
     * One profile write: the journal and, for Poké, the purse with it. A
     * journal that does not parse is never written over (`readThanksJournal`).
     */
    private writeJournal<T>(
        active: () => boolean,
        mutate: (journal: RescueThanksJournal, profile: PmdProfile) => JournalWrite<T>,
        refused: T,
    ): Promise<T> {
        return this.save.mutateProfile(current => {
            if (!active()) return { patch: {}, result: refused };
            const journal = readThanksJournal(current.rescueThanksJournal);
            if (!journal) return { patch: {}, result: refused };
            const write = mutate(journal, current);
            const patch: Partial<PmdProfile> = {};
            if (write.journal) patch.rescueThanksJournal = write.journal;
            if (write.money !== undefined) patch.money = write.money;
            if (write.bankMoney !== undefined) patch.bankMoney = write.bankMoney;
            return { patch, result: write.result };
        });
    }

    /**
     * One authenticated call to a thank-you route (`pmdCall`), with
     * the rescue calls' bound. Null when signed out: nothing is sent.
     */
    private async call<T>(send: PmdCallSend, schema?: PmdResponseSchema<T>): Promise<PmdRequestResult<T> | null> {
        if (!this.auth.isSignedIn()) return null;
        return pmdCall(send, { schema, timeoutMs: RESCUE_REQUEST_TIMEOUT_MS, session: this.auth });
    }

    /**
     * Collect one thank-you: true when the server took it. Any 2xx counts,
     * a body this build cannot read included, since the collect itself
     * landed; anything else is collected again on a later pass.
     */
    private async collectCall(thanksId: number): Promise<boolean> {
        const answer = await this.call(
            pmdRouteSend(this.http, pmdRescue.pmdCollectRescueThanks, { params: { id: String(thanksId) } }),
        );
        const status = answer?.status ?? null;
        return status !== null && status >= 200 && status < 300;
    }

    private giftLabel(gift: RescueThanksGift): string {
        return gift.kind === 'poke'
            ? this.text('story.rescue.thanks.poke', { amount: String(gift.amount) })
            : this.itemName(gift.itemId);
    }

    /** An item's name in the player's language: for the screen only, a gift travels as its id. */
    private itemName(itemId: string): string {
        return itemNameText(itemId, (key, params) => this.text(key, params));
    }

    private text(key: string, params?: Record<string, string | number>): string {
        const value = this.trans.instant(key, params);
        return typeof value === 'string' ? value : key;
    }
}
