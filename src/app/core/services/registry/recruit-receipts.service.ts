import { DestroyRef, Injectable, inject, signal } from '@angular/core';
import {
    REGISTRATION_CONFIG,
    REGISTRATION_ERRORS,
    type ReceiptKind,
    type ReceiptRequestItem,
    type RecruitReceipt,
    type RegisterReceiptResult,
    type RegistrationPlaces,
} from '@singularity/pmd-contracts';
import { BALANCE } from '../../../shared/config/balance.config';
import {
    picksToSend,
    receiptItemOf,
    receiptsToAsk,
    withPicks,
    withPicksSettled,
    withReceiptsSettled,
    withRunSettled,
    type ReceiptAsk,
    type WaitingPick,
    type WaitingRun,
} from '../../../shared/lib/registry/waiting-receipts';
import { PmdAuthService } from '../auth/pmd-auth.service';
import { CrashReportService } from '../crash-report/crash-report.service';
import { DatabaseService, type PmdRosterEntry } from '../database/database.service';
import { StoryDevStateService } from '../dev-state/story-dev-state.service';
import { SaveService } from '../save/save.service';
import { RUN_IN_PLAY } from '../sync/run-in-play';
import { SyncService } from '../sync/sync.service';
import { KeptRecruitsStore, type RecruitYes } from './kept-recruits.store';
import { RegistryService, type RunGrantRequest } from './registry.service';

/** What a yes is asked a receipt for: the run it joined on, and the rest of the request. */
export interface ReceiptWanted {
    /** The run as this entry asked for it, under the key it asked with. */
    readonly run: RunGrantRequest;
    readonly ask: ReceiptAsk;
}

/** Refusals that will never change: the receipt stops waiting. Any other is asked again later. */
const FINAL_REFUSALS: readonly string[] = [REGISTRATION_ERRORS.notEligible, REGISTRATION_ERRORS.runUnknown];

/**
 * The kinds a server may be too old to know. It refuses the whole request that
 * holds one, so each goes in requests of its own.
 */
const ASKED_APART: ReadonlySet<ReceiptKind> = new Set<ReceiptKind>(['pit-mini']);

/** What became of one receipt the player picked (`RecruitReceiptsService.register`). */
export type RegisterOutcome =
    | 'registered'
    /** Kept, and sent again by itself: no answer, or not now. */
    | 'waiting'
    /** The save has no such Pokémon to seal, so its place was not asked for. */
    | 'missing'
    | 'no-places'
    /** No place left today for a boss in its ordinary coat; there may be one for any other Pokémon. */
    | 'no-boss-places'
    | 'roster-full'
    /** It can't be registered any more. */
    | 'expired'
    | 'account-banned'
    | 'account-frozen';

/** The refusals that end a pick: the player can pick it again, or never. Any other keeps it, one this build does not know included. */
const PICK_REFUSALS: Readonly<Record<string, RegisterOutcome>> = {
    [REGISTRATION_ERRORS.dayCap]: 'no-places',
    [REGISTRATION_ERRORS.bossDayCap]: 'no-boss-places',
    [REGISTRATION_ERRORS.rosterCap]: 'roster-full',
    [REGISTRATION_ERRORS.receiptExpired]: 'expired',
    [REGISTRATION_ERRORS.receiptUnknown]: 'expired',
};

/**
 * A receipt from the Guild Register for every yes to a Pokémon (doc 28
 * §3.1.16), and the register's yes for the receipts the player picks
 * (§3.1.17). Behind `BALANCE.recruitReceipts`.
 *
 * The Pokémon joins at once and waits for nothing here. Its receipt is asked
 * for in the background, and waits in the save until it is: `nudge` tries at
 * each yes, each new floor, each town visit, when the browser is back online
 * and when an account signs in.
 */
@Injectable({ providedIn: 'root' })
export class RecruitReceiptsService {
    private readonly auth = inject(PmdAuthService);
    private readonly crashReports = inject(CrashReportService);
    private readonly db = inject(DatabaseService);
    private readonly destroyRef = inject(DestroyRef);
    private readonly kept = inject(KeptRecruitsStore);
    private readonly registry = inject(RegistryService);
    private readonly runInPlay = inject(RUN_IN_PLAY);
    private readonly save = inject(SaveService);
    private readonly storyDev = inject(StoryDevStateService);
    private readonly sync = inject(SyncService);

    private listening = false;
    private sending: Promise<void> | null = null;
    /** Something new was kept while a pass was out: look again after it. */
    private again = false;
    /** The runs this page knows the key of, by account and Idempotency-Key. */
    private readonly runKeys = new Map<string, string>();
    /** What the register said to ask again later, by run or roster id, and from when. */
    private readonly notBefore = new Map<string, number>();
    /** The kinds this server does not know (`ASKED_APART`): theirs stay in the save, for a page that finds a newer one. */
    private readonly unknownKinds = new Set<ReceiptKind>();
    /** The picks a save was already sent for: one that landed and changed nothing is not sent again at once. */
    private readonly savedFor = new Set<string>();
    /** What the last answer about each picked receipt came to, for whoever picked it. */
    private readonly outcomes = new Map<string, RegisterOutcome>();
    /** Grows each time the register issued a receipt: a list read before is short. */
    readonly issued = signal(0);
    /** The places left today, as the last registering left them. */
    readonly placesAfter = signal<RegistrationPlaces | null>(null);

    /**
     * The player said yes: keep it, write the Pokémon, ask for its receipt
     * in the background. `before` when that one joined this save already, and
     * null when it did and has left the roster since.
     *
     * No account, no receipt: signing in later does not ask for one.
     */
    async join(yes: Omit<RecruitYes, 'receipt'>, wanted?: ReceiptWanted): Promise<PmdRosterEntry | 'held' | 'before' | null> {
        const account = this.auth.accountId();
        const receipt = wanted && account !== null ? this.waitingFor(account, wanted) : undefined;
        if (!(await this.kept.keep({ ...yes, ...(receipt ? { receipt } : {}) }))) return 'before';
        try {
            return await this.kept.join(yes.id);
        } finally {
            this.nudge();
        }
    }

    /** The run's own ask was answered: its receipts need not open it again. */
    runOpened(requestKey: string, runKey: string): void {
        const account = this.auth.accountId();
        if (account !== null) this.runKeys.set(`${account}:${requestKey}`, runKey);
    }

    /**
     * Register the receipts the player picked. The choice is stored first, so
     * neither a lost answer nor a closed page undoes it, and sending it twice
     * registers it once. One outcome per receipt, by its key.
     */
    async register(receipts: readonly RecruitReceipt[]): Promise<ReadonlyMap<string, RegisterOutcome>> {
        const account = this.auth.accountId();
        if (account === null) return new Map();
        await this.kept.change(rows => withPicks(rows, account, receipts));
        for (const { receiptKey } of receipts) {
            this.notBefore.delete(receiptKey);
            this.savedFor.delete(receiptKey);
            this.outcomes.delete(receiptKey);
        }
        this.listen();
        await this.send();
        return new Map(receipts.map(({ receiptKey }) => [receiptKey, this.outcomes.get(receiptKey) ?? 'waiting']));
    }

    /** Ask for what is waiting, in the background. */
    nudge(): void {
        this.listen();
        void this.send().catch(this.crashReports.reportRejection('registry/receipts'));
    }

    /** One pass at a time; whoever comes during one is in the next. */
    send(): Promise<void> {
        this.again = true;
        this.sending ??= this.passes().finally(() => {
            this.sending = null;
        });
        return this.sending;
    }

    private waitingFor(account: number, { run, ask }: ReceiptWanted): RecruitYes['receipt'] {
        const runKey = this.runKeys.get(`${account}:${run.requestKey}`);
        const waiting = { account, run: run.requestKey, ...(runKey ? { runKey } : {}), ask };
        return {
            waiting,
            ...(runKey ? {} : { run: { kind: 'run', account, run: run.requestKey, body: this.registry.runBody(run) } }),
        };
    }

    /** Armed by the first nudge, which only a scene gives: the register is no part of the start-up. */
    private listen(): void {
        if (this.listening) return;
        this.listening = true;
        const back = () => {
            this.notBefore.clear();
            this.nudge();
        };
        window.addEventListener('online', back);
        const sessions = this.auth.sessionStarted$.subscribe(back);
        this.destroyRef.onDestroy(() => {
            window.removeEventListener('online', back);
            sessions.unsubscribe();
        });
    }

    private async passes(): Promise<void> {
        while (this.again) {
            this.again = false;
            await this.pass();
        }
    }

    /**
     * Open the runs that receipts wait for, then ask for the receipts, a
     * batch at a time, then register the ones the player picked, until none
     * is left to ask for now. Ends early when
     * the register cannot be heard, or when the account or save it began for
     * is no longer the current one.
     */
    private async pass(): Promise<void> {
        const account = this.auth.accountId();
        const version = this.auth.accountVersion;
        const generation = this.db.saveGeneration;
        const current = () =>
            BALANCE.recruitReceipts &&
            this.auth.accountId() === account &&
            this.auth.accountVersion === version &&
            this.db.saveGeneration === generation &&
            !this.storyDev.active();
        while (account !== null && current()) {
            const rows = await this.kept.rows();
            const due = receiptsToAsk(rows, account).filter(row => this.isDue(row.id) && !this.unknownKinds.has(row.receipt.ask.kind));
            const run = rows.find((row): row is WaitingRun =>
                row.kind === 'run' && this.isDue(row.run) && due.some(({ receipt }) => !receipt.runKey && receipt.run === row.run));
            const batch = oneRequestOf(due.flatMap(row => receiptItemOf(row) ?? []));
            const picks = picksToSend(rows, account)
                .filter(({ receipt }) => this.isDue(receipt.receiptKey))
                .slice(0, REGISTRATION_CONFIG.registersPerRequest);
            if (!current() || (!run && batch.length === 0 && picks.length === 0)) return;
            const heard = run
                ? await this.openRun(run, current)
                : batch.length > 0
                ? await this.askFor(batch, current)
                : await this.sendPicks(picks, current);
            if (!heard) return;
        }
    }

    /** False when nothing was heard, or the pass is over. */
    private async openRun({ account, run, body }: WaitingRun, current: () => boolean): Promise<boolean> {
        const known = this.runKeys.get(`${account}:${run}`);
        const answer = known ? { runKey: known } : await this.registry.openWaitingRun(body, run);
        if (answer === 'unheard' || !current()) return false;
        if (answer === 'later') {
            this.holdOff([run]);
            return true;
        }
        const runKey = answer === 'never' ? null : answer.runKey;
        if (runKey !== null) this.runKeys.set(`${account}:${run}`, runKey);
        await this.kept.change(rows => withRunSettled(rows, account, run, runKey));
        return true;
    }

    private async askFor(items: ReceiptRequestItem[], current: () => boolean): Promise<boolean> {
        const answer = await this.registry.requestReceipts(items);
        if (answer === 'unheard' || !current()) return false;
        const [{ kind }] = items;
        if (answer === 'refused' && ASKED_APART.has(kind)) {
            this.unknownKinds.add(kind);
            return true;
        }
        const settled = typeof answer === 'string'
            ? []
            : answer
                .filter(result => result.outcome === 'issued' || FINAL_REFUSALS.includes(result.code))
                .map(result => result.entryId);
        // One the answer leaves out waits like one it puts off
        this.holdOff(items.map(item => item.entryId).filter(id => !settled.includes(id)));
        if (settled.length > 0) await this.kept.change(rows => withReceiptsSettled(rows, settled));
        if (typeof answer !== 'string' && answer.some(result => result.outcome === 'issued')) this.issued.update(count => count + 1);
        return true;
    }

    private async sendPicks(picks: readonly WaitingPick[], current: () => boolean): Promise<boolean> {
        const roster = new Map((await this.save.getRoster()).map(entry => [entry.id, entry]));
        // Set free, or not in this save: there is nobody to seal
        const missing = picks.filter(({ receipt }) => !roster.has(receipt.entryId)).map(({ receipt }) => receipt.receiptKey);
        if (missing.length > 0) {
            await this.settlePicks(missing.map(key => [key, 'missing']));
            return true;
        }
        const keys = picks.map(({ receipt }) => receipt.receiptKey);
        const answer = await this.registry.registerReceipts(keys);
        if (answer === 'unheard' || !current()) return false;
        if (answer === 'later') {
            this.holdOff(keys);
            return true;
        }
        if ('held' in answer) {
            const outcome = answer.held === 'banned' ? 'account-banned' : 'account-frozen';
            await this.settlePicks(keys.map(key => [key, outcome]));
            return true;
        }
        const settled: [string, RegisterOutcome][] = [];
        const waiting: string[] = [];
        for (const { receipt } of picks) {
            const result = answer.results.find(({ receiptKey }) => receiptKey === receipt.receiptKey);
            const outcome = await this.pickOutcome(receipt, result);
            if (outcome === 'waiting') waiting.push(receipt.receiptKey);
            else settled.push([receipt.receiptKey, outcome]);
        }
        this.placesAfter.set(answer.places);
        await this.settlePicks(settled);
        const wantSave = answer.results.flatMap(result =>
            result.outcome === 'refused' && result.code === REGISTRATION_ERRORS.saveFirst ? [result.receiptKey] : []);
        const sentAgain = (await this.saveSent(wantSave)) ? wantSave : [];
        this.holdOff(waiting.filter(key => !sentAgain.includes(key)));
        return current();
    }

    /**
     * The register wants to see the save before it takes these picks: send
     * it, once for each, and never from inside a run, whose end sends it.
     */
    private async saveSent(keys: readonly string[]): Promise<boolean> {
        if (this.runInPlay.inPlay() || keys.every(key => this.savedFor.has(key))) return false;
        if (!(await this.sync.pushSnapshot())) return false;
        for (const key of keys) this.savedFor.add(key);
        return true;
    }

    /** What one answer means for its pick, the seal given when it is a yes. */
    private async pickOutcome(receipt: RecruitReceipt, result: RegisterReceiptResult | undefined): Promise<RegisterOutcome> {
        if (!result) return 'waiting';
        if (result.outcome === 'refused') return PICK_REFUSALS[result.code] ?? 'waiting';
        return (await this.registry.sealRegistered(receipt, result.pokemon)) ? 'registered' : 'expired';
    }

    private async settlePicks(settled: readonly (readonly [string, RegisterOutcome])[]): Promise<void> {
        if (settled.length === 0) return;
        for (const [key, outcome] of settled) this.outcomes.set(key, outcome);
        await this.kept.change(rows => withPicksSettled(rows, settled.map(([key]) => key)));
    }

    private isDue(id: string): boolean {
        return Date.now() >= (this.notBefore.get(id) ?? 0);
    }

    private holdOff(ids: readonly string[]): void {
        for (const id of ids) this.notBefore.set(id, Date.now() + BALANCE.receiptRetryMs);
    }
}

/** The next request's worth of `items`: those that may share one first, then a kind asked apart by itself. */
function oneRequestOf(items: readonly ReceiptRequestItem[]): ReceiptRequestItem[] {
    const shared = items.filter(({ kind }) => !ASKED_APART.has(kind));
    const batch = shared.length > 0 ? shared : items.filter(({ kind }) => kind === items[0].kind);
    return batch.slice(0, REGISTRATION_CONFIG.receiptsPerRequest);
}
