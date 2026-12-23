import { HttpClient } from '@angular/common/http';
import { Injectable, computed, inject, signal } from '@angular/core';
import {
    AcceptGiftRequestSchema,
    AcceptGiftResponseSchema,
    DeclineGiftResponseSchema,
    GiftReplyBodySchema,
    GiftsResponseSchema,
    ReplyToGiftResponseSchema,
    giftItemsProblems,
    pmdGifts,
    pmdXpForLevel,
    type GiftItem,
    type GiftPokemonSpec,
    type PlayerGift,
    type RegisteredPokemon,
} from '@singularity/pmd-contracts';
import { GIFTS } from '../../../shared/config/balance.config';
import { getItemDef } from '../../../shared/config/item-registry';
import { pmdCall, type PmdCallSend } from '../../../shared/lib/http/pmd-call';
import { pmdRouteSend } from '../../../shared/lib/http/pmd-route';
import { ARRIVAL_MOVES, type ArrivalMoves } from '../transfer/arrival-moves.token';
import { PmdAuthService } from '../auth/pmd-auth.service';
import { CrashReportService } from '../crash-report/crash-report.service';
import { DatabaseService, type PmdRosterEntry } from '../database/database.service';
import { SaveService } from '../save/save.service';
import { SyncService } from '../sync/sync.service';
import { TransferNoticeService } from '../transfer/transfer-notice.service';
import { ItemGrantService, type GrantResult } from './item-grant.service';
import {
    acceptsFor,
    clearAccept,
    giftItemGrantId,
    giftRefusalFromBody,
    recordAccept,
    refusalEndsGift,
    type GiftRefusal,
} from './gift-rules';

/**
 * The accept route as this build sends it: with its optional body,
 * `{ acceptKey }` (doc 81 §4). The contract documents the body but does not
 * declare it yet — api-time's served-routes parity wants the declaration to
 * land with the handler that reads it (doc 81 §9, child 3) — and `callRoute`
 * sends a body only for a route that declares one. Once the contract's route
 * declares it, this is `pmdGifts.pmdAcceptGift` again. An api-time that
 * predates keys ignores the body.
 */
const ACCEPT_GIFT_ROUTE = {
    ...pmdGifts.pmdAcceptGift,
    body: { schema: AcceptGiftRequestSchema, required: false as const },
};

/**
 * Whose accept a placement is: the session it was sent under and the save it
 * was sent for. A sign-out, an account switch or a restore while the request
 * was out leaves the ledger entry for that account's next load.
 */
interface AcceptOwner {
    readonly account: number;
    readonly generation: number;
}

/** What the mailbox can show, in the order it checks for them. */
export type MailboxState = 'signed-out' | 'loading' | 'ready' | 'offline' | 'unavailable';

export type GiftAcceptOutcome =
    | {
          ok: true;
          /**
           * The roster entry it arrived as — in storage, never the party. Null
           * for a message-only gift (#3380) or a money gift: accepting one
           * mints nothing.
           */
          entry: PmdRosterEntry | null;
          /**
           * The Poké a money gift put in this save (doc 81 §8), also when an
           * earlier pass had already credited it here; null for any other gift.
           */
          money: number | null;
          /**
           * Where each row of an item gift went (doc 81 §5), in the gift's
           * order; absent for any other gift.
           */
          items?: readonly GiftItemLanding[];
          gift: PlayerGift;
      }
    | { ok: false; reason: GiftRefusal };

/**
 * One row of an accepted item gift, and where `ItemGrantService` put it:
 *
 * - `bag` / `storage`: placed (or placed by an earlier pass on this save);
 * - `declined`: the player left it behind at the make-room panel;
 * - `pending`: no room yet. It is owed in the grant ledger and offered
 *   again at the next safe point (the square's drain), never dropped.
 */
export interface GiftItemLanding {
    readonly itemId: string;
    readonly qty: number;
    readonly outcome: 'bag' | 'storage' | 'declined' | 'pending';
}

export type GiftDeclineOutcome = { ok: true; gift: PlayerGift } | { ok: false; reason: GiftRefusal };

/** A reply's answer: the gift as it now reads, `reply` filled in. */
export type GiftReplyOutcome = { ok: true; gift: PlayerGift } | { ok: false; reason: GiftRefusal };

/**
 * What the main menu's prompt says: `message` when every gift it names is a
 * message alone (#3380), `gift` when any brings a Pokémon, Poké or items.
 */
export type MenuPromptKind = 'gift' | 'message';

/** The prompt as raised: the gifts it names, and whose they are. */
interface MenuPrompt {
    readonly gifts: readonly PlayerGift[];
    readonly userId: number | null;
}

/** The banner lines `checkOnBoot` raises, so the hub can take its own back down. */
const ARRIVED_KEYS: ReadonlySet<string> = new Set([
    'story.gift.notice.arrived',
    'story.gift.notice.arrivedMany',
    'story.gift.notice.message',
    'story.gift.notice.messageMany',
]);

interface Answer {
    status: number;
    body: unknown;
}

/**
 * Player gifts, the client half (#2662; owner 2026-10-17).
 *
 * An admin sets a Pokémon aside for one player. It waits in their mailbox —
 * the one on the post in Pokémon Square — until they accept or decline it:
 *
 * - **Accept** is final. api-time mints the register row, and the Pokémon
 *   joins the roster under that row's uuid as `origin: 'gift'`, sealed, in
 *   storage (a Trade Post withdrawal's door): a register-bound entry from the
 *   moment it lands.
 * - **Decline** is "not now". The gift stays in the mailbox's Gifts list and
 *   can be accepted any time, with no expiry.
 * - An admin may **withdraw** a pending or declined gift; the next read of the
 *   mailbox simply no longer lists it, and an accept that races it is told so.
 * - A gift may be a **message** alone (`pokemon: null`, #3380). Accepting one
 *   is the player saying "got it": nothing is minted or placed, and the
 *   roster cap does not apply. A gift whose `replyMode` is `freeText` may be
 *   answered once (`reply`).
 * - A gift may be **Poké** (doc 81 §4), credited once per save under its
 *   receipt, or **plain items** (doc 81 §5), each row handed to
 *   `ItemGrantService` under `gift:<giftId>:<itemId>`, whose ledger lands it
 *   once per save and owes what does not fit.
 *
 * Like every service-backed corner of the game it is optional (the offline
 * rule): nothing waits on it, a failure is a sentence, and the mailbox keeps
 * the gift until a later visit.
 *
 * Two orderings carry the weight:
 *
 * 1. **The save first.** Nothing is accepted until `SyncService.settled()`
 *    says this device's save is the one that stands. Placing a Pokémon into a
 *    save a restore offer then swaps out would lose it with the server
 *    insisting it was delivered (the Trade Post's withdrawal rule).
 * 2. **Record, then accept.** The accept is written to `gift-rules`' ledger
 *    before it is sent and cleared once the Pokémon is in the roster, so a
 *    tab that dies in between replays it on the next load
 *    (`recoverAccepts`) — and the server's idempotent accept hands back the
 *    same row instead of a second Pokémon.
 */
@Injectable({ providedIn: 'root' })
export class GiftService {
    private readonly auth = inject(PmdAuthService);
    private readonly arrivalMoves = inject(ARRIVAL_MOVES);
    private readonly save = inject(SaveService);
    private readonly sync = inject(SyncService);
    private readonly notices = inject(TransferNoticeService);
    private readonly crashReports = inject(CrashReportService);
    private readonly db = inject(DatabaseService);
    private readonly grants = inject(ItemGrantService);
    /** The gift routes, through their route definitions (`pmdRouteSend`). */
    private readonly http = inject(HttpClient);

    private readonly _gifts = signal<readonly PlayerGift[]>([]);
    /** The mailbox as last read: `pending` and `declined` gifts, oldest first. */
    readonly gifts = this._gifts.asReadonly();

    private readonly _state = signal<MailboxState>('signed-out');
    readonly state = this._state.asReadonly();

    /** Gift ids already put in front of the player this session. */
    private readonly offered = new Set<string>();

    /** The main menu's read, once a session: set while it runs and after a signed-in one. */
    private menuCheck: Promise<void> | null = null;

    /** Whether the main menu's prompt has been raised this session. */
    private menuPromptRaised = false;

    private readonly _menuPrompt = signal<MenuPrompt | null>(null);

    /**
     * The main menu's prompt (#3380 follow-up): the pending gifts it names,
     * for the account it read them for, or null when there is nothing to say.
     */
    readonly menuPrompt = computed<readonly PlayerGift[] | null>(() => {
        const prompt = this._menuPrompt();
        if (!prompt || !this.auth.isSignedIn() || prompt.userId !== this.userId()) return null;
        return prompt.gifts;
    });

    readonly menuPromptKind = computed<MenuPromptKind | null>(() => {
        const gifts = this.menuPrompt();
        if (!gifts) return null;
        return gifts.every(isMessageOnly) ? 'message' : 'gift';
    });

    /** One accept, decline or reply per gift at a time; a second press joins the first. */
    private readonly inFlight = new Map<string, Promise<GiftAcceptOutcome | GiftDeclineOutcome | GiftReplyOutcome>>();

    /** The replay pass in flight, so boot and a hub entry share one. */
    private recovering: Promise<PmdRosterEntry[]> | null = null;

    signedIn(): boolean {
        return this.auth.isSignedIn();
    }

    // ── the mailbox ─────────────────────────────────────────────────────────

    /** Read the mailbox. Never throws; the answer is also on `state()`. */
    async refresh(): Promise<MailboxState> {
        if (!this.auth.isSignedIn()) return this.settle('signed-out', []);
        this._state.set('loading');
        const answer = await this.request(pmdRouteSend(this.http, pmdGifts.pmdListGifts, {}));
        if (!answer) return this.settle('offline', this._gifts());
        if (answer.status === 401) return this.settle('signed-out', []);
        if (answer.status < 200 || answer.status >= 300) return this.settle('unavailable', this._gifts());
        const parsed = GiftsResponseSchema.safeParse(answer.body);
        if (!parsed.success) {
            console.warn('[Gifts] unexpected mailbox shape', parsed.error);
            return this.settle('unavailable', this._gifts());
        }
        // The route lists only these two; anything else is not the mailbox's.
        const open = parsed.data.gifts.filter(gift => gift.status === 'pending' || gift.status === 'declined');
        return this.settle('ready', [...open].sort((a, b) => a.createdAt.localeCompare(b.createdAt)));
    }

    // ── on load ─────────────────────────────────────────────────────────────

    /**
     * The boot half: once the restored session is known and the save has
     * settled, finish any accept a closed tab left behind and, when a gift is
     * waiting, say so on the notice banner. The dialog itself waits for the
     * square (`takeArrivals`), the first place a modal is the player's to
     * answer rather than an interruption.
     */
    checkOnBoot(): void {
        void this.auth.sessionReady
            .then(async () => {
                if (!this.auth.isSignedIn() || !(await this.sync.settled())) return;
                await this.recoverAccepts();
                await this.refresh();
                // The main menu's prompt says it already, and better: it opens them.
                if (this.menuPromptRaised) return;
                const waiting = this._gifts().filter(gift => gift.status === 'pending' && !this.offered.has(gift.id));
                if (waiting.length === 0) return;
                // Messages alone are never announced as a gift; a mix is.
                const messages = waiting.every(isMessageOnly);
                if (waiting.length === 1) {
                    this.notices.show(messages ? 'story.gift.notice.message' : 'story.gift.notice.arrived');
                } else {
                    this.notices.show(messages ? 'story.gift.notice.messageMany' : 'story.gift.notice.arrivedMany', { count: waiting.length });
                }
            })
            .catch(this.crashReports.reportRejection('gifts/boot-check'));
    }

    /**
     * The pending gifts to offer on this hub entry: re-read, and each one only
     * ONCE a session. A gift closed without an answer stays pending and is
     * offered again on the next load; one declined lives in the Gifts list.
     */
    async takeArrivals(): Promise<PlayerGift[]> {
        if (!this.auth.isSignedIn() || !(await this.sync.settled())) return [];
        await this.recoverAccepts();
        if ((await this.refresh()) !== 'ready') return [];
        const arrivals = this._gifts().filter(gift => gift.status === 'pending' && !this.offered.has(gift.id));
        for (const gift of arrivals) this.offered.add(gift.id);
        // The square is this session's offer now; the menu's prompt is done.
        this._menuPrompt.set(null);
        return arrivals;
    }

    // ── the main menu's prompt ──────────────────────────────────────────────

    /**
     * Entering the main menu, signed in: read the mailbox ONCE a session and,
     * when a gift is pending, raise the prompt that opens it. No polling and
     * no push; a read that fails says nothing, and still counts as the one.
     * Signed out, nothing is read and nothing is spent, so a player who signs
     * in and comes back to the menu is asked for.
     *
     * The prompt is the session's offer of the gifts it names, like the
     * square's arrival dialog: opening it or dismissing it marks them offered,
     * so neither the menu nor the square raises them again until the next
     * load. Each stays pending until the player answers it in the dialog.
     */
    promptOnMenu(): void {
        if (this.menuCheck) return;
        this.menuCheck = this.auth.sessionReady
            .then(async () => {
                if (!this.auth.isSignedIn()) {
                    this.menuCheck = null;
                    return;
                }
                const userId = this.userId();
                if ((await this.refresh()) !== 'ready' || this.userId() !== userId) return;
                const waiting = this._gifts().filter(gift => gift.status === 'pending' && !this.offered.has(gift.id));
                if (waiting.length === 0) return;
                this.menuPromptRaised = true;
                this._menuPrompt.set({ gifts: waiting, userId });
                // One voice for it: the boot banner says the same, less usefully.
                this.dismissArrivalNotice();
            })
            .catch(this.crashReports.reportRejection('gifts/menu-prompt'));
    }

    /**
     * The prompt's action: the gifts it named, for the dialog, marked offered.
     * Empty when the prompt is no longer up (a second press, a sign-out).
     */
    takeMenuPrompt(): PlayerGift[] {
        const gifts = this.menuPrompt() ?? [];
        this.retireMenuPrompt();
        return [...gifts];
    }

    /** The prompt's dismiss: hidden for this session, its gifts left pending. */
    dismissMenuPrompt(): void {
        this.retireMenuPrompt();
    }

    private retireMenuPrompt(): void {
        for (const gift of this._menuPrompt()?.gifts ?? []) this.offered.add(gift.id);
        this._menuPrompt.set(null);
    }

    /** Take the arrival banner down once the gifts it announced have been offered. */
    dismissArrivalNotice(): void {
        const notice = this.notices.notice();
        if (notice && ARRIVED_KEYS.has(notice.key)) this.notices.dismiss();
    }

    // ── accept ──────────────────────────────────────────────────────────────

    accept(giftId: string): Promise<GiftAcceptOutcome> {
        return this.once(`accept:${giftId}`, () => this.acceptNow(giftId));
    }

    private async acceptNow(giftId: string): Promise<GiftAcceptOutcome> {
        if (!this.auth.isSignedIn()) return { ok: false, reason: 'signed-out' };
        if (!(await this.sync.settled())) return { ok: false, reason: 'save-unsettled' };
        // The cap is asked BEFORE the request, so a full roster is a refusal
        // that names its remedy rather than a Pokémon the register minted and
        // this save cannot hold. (The server holds the same line.) A message
        // brings nobody, so it is only skipped for a gift known to be one, and
        // so do a money gift and an item gift.
        const known = this._gifts().find(gift => gift.id === giftId);
        // An item this build's bag does not know (a catalog newer than the
        // build): asked first, the gift stays in the mailbox for a build that
        // can, instead of being accepted into nowhere.
        if (known && known.items !== null && !canGrantItems(known.items)) return { ok: false, reason: 'update-required' };
        const bringsNobody = known !== undefined && known.pokemon === null;
        if (!bringsNobody && !(await this.save.canAddToRoster())) return { ok: false, reason: 'roster-full' };
        if (!this.auth.isSignedIn()) return { ok: false, reason: 'signed-out' };
        const owner = this.owner();
        // Recorded BEFORE it is sent; a press again after no answer keeps the key.
        const acceptKey = recordAccept(giftId, this.userId());
        const answer = await this.post(giftId, 'accept', { acceptKey });
        if (!answer.ok) return answer;
        // The player pressed Accept here, so a row with no room may open the
        // make-room panel (over the gifts dialog).
        return this.place(giftId, answer.body, owner, { interactive: true });
    }

    /**
     * Finish every accept a closed tab or a lost answer left unplaced. Each is
     * replayed — the server answers a repeat with the row it already minted —
     * and the Pokémon goes into the roster under that row's id, which
     * `addToRoster` refuses to add twice.
     */
    recoverAccepts(): Promise<PmdRosterEntry[]> {
        this.recovering ??= this.recoverNow().finally(() => (this.recovering = null));
        return this.recovering;
    }

    private async recoverNow(): Promise<PmdRosterEntry[]> {
        const placed: PmdRosterEntry[] = [];
        try {
            if (!this.auth.isSignedIn() || !(await this.sync.settled())) return placed;
            for (const { giftId, acceptKey } of acceptsFor(this.userId())) {
                const owner = this.owner();
                const answer = await this.post(giftId, 'accept', { acceptKey });
                if (!answer.ok) {
                    // Still unanswered: keep it for the next load.
                    if (answer.reason === 'offline' || answer.reason === 'unavailable') break;
                    continue;
                }
                // A replay nobody pressed for: a row with no room stays owed,
                // and the square's drain asks about it, where a modal is safe.
                const outcome = await this.place(giftId, answer.body, owner, { interactive: false });
                if (outcome.ok && outcome.entry) placed.push(outcome.entry);
            }
        } catch (error) {
            // A background courtesy; it must never reject into the hub.
            this.crashReports.reportRejection('gifts/recover-accepts')(error);
        }
        return placed;
    }

    /**
     * An accepted gift's answer → the roster entry, or the money. Clears the
     * ledger once it is in. `owner` is the session and save the accept was
     * sent under: a sign-out or an account switch while it was in flight
     * leaves the ledger entry for that account's next load rather than
     * placing its Pokémon (or its Poké) in this save.
     */
    private async place(giftId: string, body: unknown, owner: AcceptOwner, opts: { interactive: boolean }): Promise<GiftAcceptOutcome> {
        const account = owner.account;
        const parsed = AcceptGiftResponseSchema.safeParse(body);
        if (!parsed.success) {
            // Accepted (200), but not in a shape this build can place. The
            // ledger keeps it, so a build that can will place it.
            console.warn('[Gifts] unexpected accept shape', parsed.error);
            return { ok: false, reason: 'failed' };
        }
        const { gift, pokemon, acceptedHere } = parsed.data;
        if (this.auth.accountVersion !== account) return { ok: false, reason: 'signed-out' };
        if (gift.money !== null) return this.creditMoney(giftId, gift, gift.money, acceptedHere, owner);
        if (gift.items !== null) return this.grantItems(giftId, gift, gift.items, acceptedHere, owner, opts.interactive);
        if (!gift.pokemon || !pokemon) {
            // A message-only gift: the accept is the whole of it.
            clearAccept(giftId);
            this.forget(giftId);
            return { ok: true, entry: null, money: null, gift };
        }
        if (pokemon.status !== 'active') {
            // Released (or moved on) since it was minted — from another
            // device, after its own accept. Nothing here to place.
            clearAccept(giftId);
            this.forget(giftId);
            return { ok: false, reason: 'already-accepted' };
        }
        const spec = gift.pokemon;
        const options = await giftEntryOptions(spec, pokemon, this.arrivalMoves);
        if (this.auth.accountVersion !== account) return { ok: false, reason: 'signed-out' };
        const entry = await this.save.addToRoster(pokemon.species, spec.level, options);
        clearAccept(giftId);
        this.forget(giftId);
        this.sync.markDirty();
        return { ok: true, entry, money: null, gift };
    }

    /**
     * An accepted money gift → Poké in this save, exactly once (doc 81 §4).
     *
     * - `acceptedHere` false: the accept was another slot's or another
     *   device's (the server holds a different key, or this ledger had none).
     *   Nothing is credited here; the money is that save's. The ledger entry
     *   is spent, and the player is told where it went.
     * - Otherwise the amount and its receipt land in one save commit
     *   (`SaveService.creditGiftMoney`), so a replay after a lost answer, or
     *   after a tab died between the commit and clearing the ledger, finds
     *   the receipt and adds nothing.
     * - The save or account moved while the accept was out: nothing is
     *   written and the entry stays for that account's next load.
     */
    private async creditMoney(
        giftId: string,
        gift: PlayerGift,
        amount: number,
        acceptedHere: boolean,
        owner: AcceptOwner,
    ): Promise<GiftAcceptOutcome> {
        if (!acceptedHere) {
            clearAccept(giftId);
            this.forget(giftId);
            return { ok: false, reason: 'accepted-elsewhere' };
        }
        const credit = await this.save.creditGiftMoney(giftId, amount, () => this.owns(owner));
        if (credit === null) return { ok: false, reason: 'signed-out' };
        clearAccept(giftId);
        this.forget(giftId);
        this.sync.markDirty();
        return { ok: true, entry: null, money: amount, gift };
    }

    /**
     * An accepted item gift → its rows in this save, each exactly once (doc 81
     * §5).
     *
     * - `acceptedHere` false: another slot's or device's accept, as for money.
     *   Nothing is granted here.
     * - An item this build does not know: the ledger keeps the entry, so a
     *   build that can will grant it (the unparsable shape's rule).
     * - Otherwise each row is `ItemGrantService.grant` under
     *   `gift:<giftId>:<itemId>`. Its pending ledger is the once-bound: a
     *   replay after a lost answer, or after a tab died part-way through the
     *   rows, finds the rows already settled and lands only the rest. A row
     *   with no room opens the make-room panel when `interactive`, or stays
     *   owed for the next drain; either way it is the grant ledger's now, so
     *   the accept ledger is cleared.
     * - The save or account moved while the accept was out (or between two
     *   rows): nothing more is granted and the entry stays for that account's
     *   next load.
     */
    private async grantItems(
        giftId: string,
        gift: PlayerGift,
        items: readonly GiftItem[],
        acceptedHere: boolean,
        owner: AcceptOwner,
        interactive: boolean,
    ): Promise<GiftAcceptOutcome> {
        if (!acceptedHere) {
            clearAccept(giftId);
            this.forget(giftId);
            return { ok: false, reason: 'accepted-elsewhere' };
        }
        if (!canGrantItems(items)) return { ok: false, reason: 'update-required' };
        const landed: GiftItemLanding[] = [];
        for (const { itemId, qty } of items) {
            if (!this.owns(owner)) return { ok: false, reason: 'signed-out' };
            const id = giftItemGrantId(giftId, itemId);
            const result = await this.grants.grant({ id, itemId, qty, source: 'gift', interactive });
            // A grant that found its save gone answers `pending` having
            // written nothing; the owner check says which `pending` it was.
            if (!this.owns(owner)) return { ok: false, reason: 'signed-out' };
            landed.push({ itemId, qty, outcome: await this.landingOf(id, result) });
        }
        clearAccept(giftId);
        this.forget(giftId);
        this.sync.markDirty();
        return { ok: true, entry: null, money: null, items: landed, gift };
    }

    /** A grant's answer as the card says it: a row settled before reads as how it was settled. */
    private async landingOf(id: string, result: GrantResult): Promise<GiftItemLanding['outcome']> {
        const settled = result === 'already-granted' ? await this.grants.outcomeOf(id) : result;
        return settled === 'bag' || settled === 'storage' || settled === 'declined' ? settled : 'pending';
    }

    // ── decline ─────────────────────────────────────────────────────────────

    decline(giftId: string): Promise<GiftDeclineOutcome> {
        return this.once(`decline:${giftId}`, () => this.declineNow(giftId));
    }

    private async declineNow(giftId: string): Promise<GiftDeclineOutcome> {
        if (!this.auth.isSignedIn()) return { ok: false, reason: 'signed-out' };
        const answer = await this.post(giftId, 'decline', {});
        if (!answer.ok) return answer;
        const parsed = DeclineGiftResponseSchema.safeParse(answer.body);
        if (!parsed.success) {
            console.warn('[Gifts] unexpected decline shape', parsed.error);
            return { ok: false, reason: 'failed' };
        }
        const declined = parsed.data.gift;
        this._gifts.update(gifts => gifts.map(gift => (gift.id === declined.id ? declined : gift)));
        return { ok: true, gift: declined };
    }

    // ── reply ───────────────────────────────────────────────────────────────

    /**
     * Write back to a gift that asked for it (`replyMode: 'freeText'`), once.
     * The text is held to the contract's rule here first, so a reply the
     * server would refuse for its shape is said before it is sent.
     */
    reply(giftId: string, text: string): Promise<GiftReplyOutcome> {
        return this.once(`reply:${giftId}`, () => this.replyNow(giftId, text));
    }

    private async replyNow(giftId: string, text: string): Promise<GiftReplyOutcome> {
        if (!this.auth.isSignedIn()) return { ok: false, reason: 'signed-out' };
        const body = GiftReplyBodySchema.safeParse(text);
        if (!body.success) return { ok: false, reason: 'reply-invalid' };
        const answer = await this.post(giftId, 'reply', { text: body.data });
        if (!answer.ok) return answer;
        const parsed = ReplyToGiftResponseSchema.safeParse(answer.body);
        if (!parsed.success) {
            console.warn('[Gifts] unexpected reply shape', parsed.error);
            return { ok: false, reason: 'failed' };
        }
        const replied = parsed.data.gift;
        this._gifts.update(gifts => gifts.map(gift => (gift.id === replied.id ? replied : gift)));
        return { ok: true, gift: replied };
    }

    // ── internals ───────────────────────────────────────────────────────────

    private settle(state: MailboxState, gifts: readonly PlayerGift[]): MailboxState {
        this._gifts.set(gifts);
        this._state.set(state);
        return state;
    }

    private forget(giftId: string): void {
        this._gifts.update(gifts => gifts.filter(gift => gift.id !== giftId));
    }

    private userId(): number | null {
        return this.auth.user?.()?.id ?? null;
    }

    /** The session and save an accept is sent under, read as it is sent. */
    private owner(): AcceptOwner {
        return { account: this.auth.accountVersion, generation: this.db.saveGeneration };
    }

    /** Still the session and save `owner` was read under. */
    private owns(owner: AcceptOwner): boolean {
        return this.auth.accountVersion === owner.account && this.db.saveGeneration === owner.generation;
    }

    private once<T extends GiftAcceptOutcome | GiftDeclineOutcome | GiftReplyOutcome>(key: string, work: () => Promise<T>): Promise<T> {
        const running = this.inFlight.get(key) as Promise<T> | undefined;
        if (running) return running;
        const pass = work().finally(() => this.inFlight.delete(key));
        this.inFlight.set(key, pass);
        return pass;
    }

    /**
     * POST an accept (its ledger entry's `acceptKey`, sent as JSON), a decline
     * or a reply (`text`, sent as JSON). The accept is already in the ledger;
     * a definite refusal clears it again, while no answer (offline, a 5xx)
     * keeps it for `recoverAccepts`, because the server may have done it.
     */
    private async post(
        giftId: string,
        action: 'accept' | 'decline' | 'reply',
        opts: { acceptKey?: string; text?: string },
    ): Promise<{ ok: true; body: unknown } | { ok: false; reason: GiftRefusal }> {
        if (!this.auth.isSignedIn()) return { ok: false, reason: 'signed-out' };
        const id = giftId;
        const send: PmdCallSend =
            action === 'accept'
                ? pmdRouteSend(this.http, ACCEPT_GIFT_ROUTE, { params: { id }, body: { acceptKey: opts.acceptKey } })
                : action === 'decline'
                  ? pmdRouteSend(this.http, pmdGifts.pmdDeclineGift, { params: { id } })
                  : pmdRouteSend(this.http, pmdGifts.pmdReplyToGift, { params: { id }, body: { text: opts.text ?? '' } });
        const answer = await this.request(send);
        if (!answer) return { ok: false, reason: 'offline' };
        if (answer.status >= 500) return { ok: false, reason: 'unavailable' };
        if (answer.status >= 200 && answer.status < 300) return { ok: true, body: answer.body };
        // A definite no: nothing was accepted, so there is nothing to replay.
        if (action === 'accept') clearAccept(giftId);
        if (answer.status === 401) return { ok: false, reason: 'signed-out' };
        const reason = giftRefusalFromBody(answer.body);
        if (refusalEndsGift(reason)) this.forget(giftId);
        return { ok: false, reason };
    }

    /** A request that gives up; null is "no answer" (offline, aborted, DNS, too slow). */
    private async request(send: PmdCallSend): Promise<Answer | null> {
        const answer = await pmdCall(send, { timeoutMs: GIFTS.requestTimeoutMs, session: this.auth });
        if (answer.ok) return { status: answer.status, body: answer.data };
        return answer.status === null ? null : { status: answer.status, body: answer.body };
    }
}

/**
 * Whether this build can put every row of an item gift in the bag: each id a
 * giftable plain item in the shared catalog (`giftItemsProblems`, the
 * server's own check) and an item this build's registry knows. A catalog
 * newer than the build is the one way to fail it.
 */
export function canGrantItems(items: readonly GiftItem[]): boolean {
    return giftItemsProblems(items).length === 0 && items.every(({ itemId }) => getItemDef(itemId) !== undefined);
}

/** A gift that brings nothing but its message (#3380): no Pokémon, no Poké, no items. */
export function isMessageOnly(gift: PlayerGift): boolean {
    return gift.pokemon === null && gift.money === null && gift.items === null;
}

/**
 * How an accepted Pokémon gift joins the roster. Identity — species, coat, gender,
 * the id — is the REGISTER row's, because that is what the seal vouches for;
 * the rest is the gift's spec, which the server checked against the same
 * bounds a roster entry has. Moves go through `arrivalMoves`, the rule every
 * arrival is held to: a move PMD does not implement is never offered, and an
 * empty moveset is the species' own default at that level.
 */
export async function giftEntryOptions(
    spec: GiftPokemonSpec,
    pokemon: RegisteredPokemon,
    arrivalMoves: ArrivalMoves,
): Promise<Parameters<SaveService['addToRoster']>[2]> {
    return {
        id: pokemon.id,
        origin: 'gift',
        registeredAt: pokemon.createdAt,
        shiny: pokemon.shiny,
        gender: pokemon.gender,
        moves: await arrivalMoves(pokemon.species, spec.level, spec.moves),
        xp: pmdXpForLevel(spec.level),
        ...(spec.iq ? { iq: spec.iq } : {}),
        ...(spec.heldItem ? { heldItem: spec.heldItem } : {}),
        ...(spec.statBoosts ? { statBoosts: spec.statBoosts } : {}),
        toStorage: true,
    };
}
