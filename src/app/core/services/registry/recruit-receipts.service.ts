import { DestroyRef, Injectable, inject } from '@angular/core';
import { REGISTRATION_CONFIG, REGISTRATION_ERRORS } from '@singularity/pmd-contracts';
import { BALANCE } from '../../../shared/config/balance.config';
import {
    receiptItemOf,
    receiptsToAsk,
    withReceiptsSettled,
    withRunSettled,
    type ReceiptAsk,
    type WaitingRun,
} from '../../../shared/lib/registry/waiting-receipts';
import { PmdAuthService } from '../auth/pmd-auth.service';
import { CrashReportService } from '../crash-report/crash-report.service';
import { DatabaseService, type PmdRosterEntry } from '../database/database.service';
import { StoryDevStateService } from '../dev-state/story-dev-state.service';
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
 * A receipt from the Guild Register for every yes to a Pokémon (doc 28
 * §3.1.16). Behind `BALANCE.recruitReceipts`, which is off.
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
    private readonly storyDev = inject(StoryDevStateService);

    private listening = false;
    private sending: Promise<void> | null = null;
    /** Something new was kept while a pass was out: look again after it. */
    private again = false;
    /** The runs this page knows the key of, by account and Idempotency-Key. */
    private readonly runKeys = new Map<string, string>();
    /** What the register said to ask again later, by run or roster id, and from when. */
    private readonly notBefore = new Map<string, number>();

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
     * batch at a time, until none is left to ask for now. Ends early when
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
            const due = receiptsToAsk(rows, account).filter(row => this.isDue(row.id));
            const run = rows.find((row): row is WaitingRun =>
                row.kind === 'run' && this.isDue(row.run) && due.some(({ receipt }) => !receipt.runKey && receipt.run === row.run));
            const batch = due.flatMap(row => receiptItemOf(row) ?? []).slice(0, REGISTRATION_CONFIG.receiptsPerRequest);
            if (!current() || (!run && batch.length === 0)) return;
            const heard = run ? await this.openRun(run, current) : await this.askFor(batch, current);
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

    private async askFor(items: Parameters<RegistryService['requestReceipts']>[0], current: () => boolean): Promise<boolean> {
        const answer = await this.registry.requestReceipts(items);
        if (answer === 'unheard' || !current()) return false;
        const settled = answer === 'later'
            ? []
            : answer
                .filter(result => result.outcome === 'issued' || FINAL_REFUSALS.includes(result.code))
                .map(result => result.entryId);
        // One the answer leaves out waits like one it puts off
        this.holdOff(items.map(item => item.entryId).filter(id => !settled.includes(id)));
        if (settled.length > 0) await this.kept.change(rows => withReceiptsSettled(rows, settled));
        return true;
    }

    private isDue(id: string): boolean {
        return Date.now() >= (this.notBefore.get(id) ?? 0);
    }

    private holdOff(ids: readonly string[]): void {
        for (const id of ids) this.notBefore.set(id, Date.now() + BALANCE.receiptRetryMs);
    }
}
