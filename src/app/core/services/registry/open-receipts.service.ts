import { Injectable, computed, inject, signal } from '@angular/core';
import { gameDayKey, type RecruitReceipt, type RegistrationPlaces } from '@singularity/pmd-contracts';
import { BALANCE } from '../../../shared/config/balance.config';
import { receiptFitsEntry } from '../../../shared/lib/registry/acquisition-grant';
import { picksToSend, receiptsToAsk } from '../../../shared/lib/registry/waiting-receipts';
import { PmdAuthService } from '../auth/pmd-auth.service';
import { GAME_CLOCK } from '../clock/game-clock';
import { DatabaseService, type PmdRosterEntry } from '../database/database.service';
import { SaveService } from '../save/save.service';
import { KeptRecruitsStore } from './kept-recruits.store';
import { RecruitReceiptsService, type RegisterOutcome } from './recruit-receipts.service';
import { RegistryService } from './registry.service';

/** One Pokémon that joined and can still be registered. */
export interface OpenReceipt {
    readonly receipt: RecruitReceipt;
    /** It on this save's roster; null when it is not there (it joined on another device, was set free, or is `held`). */
    readonly entry: PmdRosterEntry | null;
    /** A prize the roster had no room for: this save has it, and it joins once it is claimed (`RegistryService.claimPrize`). */
    readonly held: boolean;
    /** The player picked it, and the register has not answered yet. */
    readonly picked: boolean;
}

export type OpenReceiptsState = 'unread' | 'reading' | 'read' | 'unheard';

/** Whose list was read: a list is one account's, over one save. */
interface Owner {
    readonly account: number;
    readonly generation: number;
}

/**
 * The profile setting that holds the `issuedAt` of the newest receipt the
 * player has seen the list with. In the synced settings bag, so the list does
 * not open again on another device, and needs no schema version.
 */
export const REGISTER_LIST_ANSWERED_SETTING = 'registerListAnswered';

/**
 * The Pokémon of this account that can still be registered (doc 28 §3.1.17):
 * the server's open receipts, each beside its Pokémon in this save. The list
 * after a run and the one at Chansey's desk are both this one.
 *
 * Read when somebody asks (`refresh`, `refreshIfStale`), never on a timer.
 */
@Injectable({ providedIn: 'root' })
export class OpenReceiptsService {
    private readonly auth = inject(PmdAuthService);
    private readonly clock = inject(GAME_CLOCK);
    private readonly db = inject(DatabaseService);
    private readonly kept = inject(KeptRecruitsStore);
    private readonly recruits = inject(RecruitReceiptsService);
    private readonly registry = inject(RegistryService);
    private readonly save = inject(SaveService);

    private readonly owner = signal<Owner | null>(null);
    private readonly _state = signal<OpenReceiptsState>('unread');
    private readonly receipts = signal<readonly RecruitReceipt[]>([]);
    private readonly _places = signal<RegistrationPlaces | null>(null);
    private readonly _unsent = signal(0);
    private readonly roster = signal<ReadonlyMap<string, PmdRosterEntry>>(new Map());
    private readonly held = signal<ReadonlySet<string>>(new Set());
    private readonly picks = signal<ReadonlySet<string>>(new Set());
    /** What the list knew when it was read: the receipts issued by then, and the game day of its places. */
    private readAt = { issued: -1, day: '' };
    private pass = 0;

    private readonly mine = computed(() => {
        const owner = this.owner();
        return owner !== null && owner.account === this.auth.accountId() && owner.generation === this.db.saveGeneration;
    });

    readonly state = computed(() => (this.mine() ? this._state() : 'unread'));
    readonly places = computed(() => (this.mine() ? this._places() : null));
    /** How many joined whose receipt is not here yet. */
    readonly unsent = computed(() => (this.mine() ? this._unsent() : 0));
    /** Every open receipt, newest first. */
    readonly rows = computed<readonly OpenReceipt[]>(() => {
        if (!this.mine()) return [];
        const roster = this.roster();
        const held = this.held();
        const picks = this.picks();
        return this.receipts().map(receipt => {
            const entry = roster.get(receipt.entryId);
            return {
                receipt,
                entry: entry && receiptFitsEntry(receipt, entry) ? entry : null,
                held: held.has(receipt.entryId),
                picked: picks.has(receipt.receiptKey),
            };
        });
    });
    /** Those the player can pick now: in this save, and not picked already. */
    readonly choices = computed(() => this.rows().filter(row => row.entry !== null && !row.picked));

    /** Read the list again, all of it. False when the register could not be heard, or the account or save changed. */
    async refresh(): Promise<boolean> {
        const account = this.auth.accountId();
        const pass = ++this.pass;
        if (account === null) {
            this.owner.set(null);
            return false;
        }
        const owner = { account, generation: this.db.saveGeneration };
        const current = () => pass === this.pass && this.auth.accountId() === account && this.db.saveGeneration === owner.generation;
        if (!this.mine()) {
            this.receipts.set([]);
            this._places.set(null);
        }
        this.owner.set(owner);
        this._state.set('reading');
        const readAt = { issued: this.recruits.issued(), day: gameDayKey(this.clock.now()) };
        const found: RecruitReceipt[] = [];
        let places: RegistrationPlaces | null = null;
        let cursor: string | null = null;
        for (let page = 0; page < BALANCE.openReceiptPagesMax; page++) {
            const answer = await this.registry.listReceipts(cursor ?? undefined);
            if (!current()) return false;
            if (answer === 'unheard') {
                this._state.set('unheard');
                return false;
            }
            places = answer.places;
            found.push(...answer.items);
            cursor = answer.hasMore ? answer.nextCursor : null;
            if (cursor === null) break;
        }
        await this.readSave();
        if (!current()) return false;
        const now = this.clock.now().getTime();
        this.receipts.set(found.filter(receipt => Date.parse(receipt.registerBy) > now));
        this._places.set(places);
        this.readAt = readAt;
        this._state.set('read');
        return true;
    }

    /** `refresh`, unless what is here is still the whole truth: a square is walked into far more often than a Pokémon joins. */
    async refreshIfStale(): Promise<boolean> {
        const stale = this.state() !== 'read' ||
            this.readAt.issued !== this.recruits.issued() ||
            this.readAt.day !== gameDayKey(this.clock.now());
        if (stale) return this.refresh();
        await this.readSave();
        return true;
    }

    /** The places left today as last heard, or null when that was on another game day, or never. */
    placesToday(): RegistrationPlaces | null {
        return this.readAt.day === gameDayKey(this.clock.now()) ? this.places() : null;
    }

    /** Register what the player picked, and take what is settled off the list. */
    async register(chosen: readonly RecruitReceipt[]): Promise<ReadonlyMap<string, RegisterOutcome>> {
        const outcomes = await this.recruits.register(chosen);
        this.receipts.update(receipts => receipts.filter(({ receiptKey }) => {
            const outcome = outcomes.get(receiptKey);
            return outcome !== 'registered' && outcome !== 'expired';
        }));
        const places = this.recruits.placesAfter();
        const answered = [...outcomes.values()].some(outcome => outcome === 'registered' || outcome === 'no-places' || outcome === 'no-boss-places' || outcome === 'roster-full');
        if (places && answered) this._places.set(places);
        await this.readSave();
        return outcomes;
    }

    /** Is there one to pick that the player has not seen the list with, and a place for it? */
    async hasNew(): Promise<boolean> {
        const places = this.places();
        const answered = await this.answeredUntil();
        return this.choices().some(({ receipt }) => placesFor(receipt, places) > 0 && Date.parse(receipt.issuedAt) > answered);
    }

    /** The player closed the list, whatever they picked: it does not open by itself for these again. */
    async noteAnswered(): Promise<void> {
        const newest = Math.max(...this.rows().map(({ receipt }) => Date.parse(receipt.issuedAt)), this.answering);
        if (!Number.isFinite(newest)) return;
        await this.save.mutateProfile(
            current => {
                const settings = current.settings ?? {};
                if (newest <= timeOf(settings[REGISTER_LIST_ANSWERED_SETTING])) return { patch: {}, result: undefined };
                const answered = new Date(newest).toISOString();
                return { patch: { settings: { ...settings, [REGISTER_LIST_ANSWERED_SETTING]: answered } }, result: undefined };
            },
            // The game's own note: looking at a list is not playing the save.
            { housekeeping: true },
        );
    }

    /** The newest receipt on the list as it opened: registering it takes it off, and it was seen all the same. */
    private answering = -Infinity;

    noteOpened(): void {
        this.answering = Math.max(-Infinity, ...this.rows().map(({ receipt }) => Date.parse(receipt.issuedAt)));
    }

    private async answeredUntil(): Promise<number> {
        return timeOf((await this.save.getProfile()).settings?.[REGISTER_LIST_ANSWERED_SETTING]);
    }

    /** This save's half: who is on the roster, what is picked, and what has no receipt yet. */
    private async readSave(): Promise<void> {
        const [roster, rows, prizes] = await Promise.all([this.save.getRoster(), this.kept.rows(), this.registry.pendingPrizes()]);
        const account = this.auth.accountId();
        this.roster.set(new Map(roster.map(entry => [entry.id, entry])));
        this.held.set(new Set(prizes.map(prize => prize.id)));
        this.picks.set(new Set(account === null ? [] : picksToSend(rows, account).map(({ receipt }) => receipt.receiptKey)));
        this._unsent.set(account === null ? 0 : receiptsToAsk(rows, account).length);
    }
}

/** A boss in its ordinary coat, which has fewer places in a day than the rest. */
export function isOrdinaryBoss({ kind, shiny }: Pick<RecruitReceipt, 'kind' | 'shiny'>): boolean {
    return kind === 'boss' && !shiny;
}

/** The places left today that `receipt` can take. */
export function placesFor(receipt: Pick<RecruitReceipt, 'kind' | 'shiny'>, places: RegistrationPlaces | null): number {
    if (!places) return 0;
    return isOrdinaryBoss(receipt) ? Math.min(places.left, places.ordinaryBossesLeft) : places.left;
}

function timeOf(stored: unknown): number {
    const time = typeof stored === 'string' ? Date.parse(stored) : NaN;
    return Number.isNaN(time) ? 0 : time;
}
