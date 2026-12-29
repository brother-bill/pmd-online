import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { TranslationService } from '@singularity/ngx-utils';
import { ScreenNoticeService } from '../../../core/services/screen-notice/screen-notice.service';
import { enInstant } from '../../../../testing/en-pack';
import { FakeAccountRestriction } from '../../../../testing/fake-account-restriction';
import { Subject } from 'rxjs';
import { TradeDialogComponent, type TradeDialogData } from '../ui/dialog/trade-dialog/trade-dialog.component';
import {
    TradeRequestDialogComponent,
    type TradeRequestAnswer,
} from '../ui/dialog/trade-request-dialog/trade-request-dialog.component';
import type { RequesterLedgerRow, TradeRow } from '../lib/trade-protocol';
import type { TradePhase, TradeView } from '../lib/trade/trade-machine';
import { BALANCE } from '../../../shared/config/balance.config';
import { CrashReportService } from '../../../core/services/crash-report/crash-report.service';
import { DialogService } from '../../../core/services/dialog/dialog.service';
import { DungeonRunService } from '../../dungeon/services/dungeon-run.service';
import { PartySessionService } from './party-session.service';
import { TableSessionService } from './table-session.service';
import { RestaurantSessionService } from '../../restaurant/services/restaurant-session.service';
import { SaveService } from '../../../core/services/save/save.service';
import { TradeLedgerService } from './trade-ledger.service';
import { TradePromptService } from './trade-prompt.service';
import { TradeSessionService, type TradeRequestOutcome } from './trade-session.service';

/**
 * TR-5's adapter (doc 54 §6): an incoming `ask` opens the request prompt as
 * an `alertdialog`, its answer reaches the session, Look opens the table,
 * the table's actions are the session's calls, and every close is a
 * `dismiss()` of THAT trade only. The session is a stand-in whose `live()`
 * the spec moves by hand; the session's own behaviour is
 * `trade-session.service.spec.ts`'s, and the two dialogs' are their specs'.
 */

function view(id: string, phase: TradePhase, extra: Partial<TradeView> = {}): TradeView {
    return {
        id,
        role: phase === 'asking' ? 'requester' : 'partner',
        phase,
        peer: { name: 'Teddi', species: 'Teddiursa' },
        mine: [],
        theirs: [],
        myReady: false,
        theirReady: false,
        canEdit: phase === 'open',
        canCancel: ['asking', 'asked', 'open'].includes(phase),
        handingOver: false,
        readyDeadline: null,
        overLimit: null,
        furniture: 'yes',
        stop: null,
        lastChange: null,
        ...extra,
    };
}

/** `TradeSessionService`'s UI seam, with `live()` under the spec's hand. */
class FakeSession {
    readonly liveSig = signal<TradeView | null>(null);
    readonly live = this.liveSig.asReadonly();
    onIncoming?: (view: TradeView) => void;
    onRestrictedAsk?: (name: string) => void;
    requestOutcome: TradeRequestOutcome = 'asked';
    readonly start = vi.fn(async () => undefined);
    readonly accept = vi.fn(async () => {
        const live = this.liveSig();
        if (live?.phase === 'asked') this.liveSig.set({ ...live, phase: 'open', canEdit: true });
    });
    readonly decline = vi.fn(async () => undefined);
    readonly offer = vi.fn(async (_rows: readonly TradeRow[]) => undefined);
    readonly ready = vi.fn(async () => undefined);
    readonly unready = vi.fn(async () => undefined);
    readonly cancel = vi.fn(async () => undefined);
    readonly dismiss = vi.fn(async () => this.liveSig.set(null));
    readonly reclaim = vi.fn(async (_id: string) => undefined);
    readonly request = vi.fn(async (_peerId: string) => {
        if (this.requestOutcome === 'asked') this.liveSig.set(view('mine', 'asking'));
        return this.requestOutcome;
    });

    /** What the session does on an `ask` that passes its refusals. */
    asked(id: string): void {
        const v = view(id, 'asked');
        this.liveSig.set(v);
        this.onIncoming?.(v);
    }
}

/** A CDK dialog ref as far as the service uses one. */
class FakeRef<R> {
    readonly closedSubject = new Subject<R | undefined>();
    readonly closed = this.closedSubject.asObservable();
    isClosed = false;
    close(result?: R): void {
        if (this.isClosed) return;
        this.isClosed = true;
        this.closedSubject.next(result);
        this.closedSubject.complete();
    }
}

interface Opened {
    component: unknown;
    config: { role?: string; data?: unknown };
    options?: { prompt?: boolean };
    ref: FakeRef<unknown>;
}

function setup(opts: { busy?: boolean; pending?: number } = {}) {
    const session = new FakeSession();
    const opened: Opened[] = [];
    const dialogs = {
        open: vi.fn((component: unknown, config: Opened['config'], options?: Opened['options']) => {
            const ref = new FakeRef<unknown>();
            opened.push({ component, config, options, ref });
            return ref;
        }),
    };
    const bag = [{ itemId: 'oran_berry', qty: 5, stickyQty: 0 }];
    const save = { getBag: vi.fn(async () => bag) };
    const pending = signal<readonly RequesterLedgerRow[]>(
        Array.from(
            { length: opts.pending ?? 0 },
            (_, i) => ({ id: `t${i}`, role: 'requester', phase: 'escrowed' }) as RequesterLedgerRow,
        ),
    );
    const reportRejection = vi.fn(() => () => undefined);
    const restriction = new FakeAccountRestriction();
    TestBed.configureTestingModule({
        providers: [
            restriction.provider(),
            { provide: TranslationService, useValue: { instant: enInstant } },
            { provide: TradeSessionService, useValue: session },
            { provide: TradeLedgerService, useValue: { pending } },
            { provide: SaveService, useValue: save },
            { provide: DialogService, useValue: dialogs },
            { provide: CrashReportService, useValue: { reportRejection } },
            // `activity-busy.ts`'s inputs: free, unless `busy` puts us at a table.
            {
                provide: PartySessionService,
                useValue: { worldSelfId: () => null, worldRoster: () => [], localPresence: () => ({ inCutscene: 0 }) },
            },
            { provide: DungeonRunService, useValue: { isActive: () => false, sparring: () => null } },
            { provide: TableSessionService, useValue: { isOpen: () => opts.busy ?? false } },
            { provide: RestaurantSessionService, useValue: { active: false } },
        ],
    });
    const service = TestBed.inject(TradePromptService);
    service.start();
    TestBed.tick();
    const prompts = () => opened.filter(o => o.component === TradeRequestDialogComponent);
    const tables = () => opened.filter(o => o.component === TradeDialogComponent);
    return { service, session, opened, prompts, tables, save, pending, restriction };
}

/** Let queued promise callbacks and effects run. */
async function settle(): Promise<void> {
    await Promise.resolve();
    await Promise.resolve();
    TestBed.tick();
}

afterEach(() => TestBed.resetTestingModule());

describe('TradePromptService — boot', () => {
    it("makes the session's boot call once, on construction", () => {
        const { session } = setup();
        expect(session.start).toHaveBeenCalledTimes(1);
        expect(session.onIncoming).toBeTypeOf('function');
    });
});

describe('TradePromptService — being asked (doc 54 §6.2)', () => {
    it('opens the request as an alertdialog prompt naming the asker', () => {
        const { session, prompts } = setup();
        session.asked('t1');
        expect(prompts()).toHaveLength(1);
        const [prompt] = prompts();
        expect(prompt.config.role).toBe('alertdialog');
        expect(prompt.options).toEqual({ prompt: true });
        expect(prompt.config.data).toEqual({ name: 'Teddi' });
    });

    it('Look accepts, then opens the table on the open trade', async () => {
        const { session, prompts, tables, save } = setup();
        session.asked('t1');
        (prompts()[0].ref as FakeRef<TradeRequestAnswer>).close('look');
        await settle();
        expect(session.accept).toHaveBeenCalledTimes(1);
        expect(session.decline).not.toHaveBeenCalled();
        expect(tables()).toHaveLength(1);
        const data = tables()[0].config.data as TradeDialogData;
        expect(data.view().id).toBe('t1');
        expect(data.view().phase).toBe('open');
        await settle();
        expect(save.getBag).toHaveBeenCalled();
        expect(data.bag()).toEqual([{ itemId: 'oran_berry', qty: 5, stickyQty: 0 }]);
    });

    for (const answer of ['decline', undefined] as const) {
        it(`${answer ?? 'ESC / a scene handoff'} declines, and opens no table`, async () => {
            const { session, prompts, tables } = setup();
            session.asked('t1');
            (prompts()[0].ref as FakeRef<TradeRequestAnswer>).close(answer);
            await settle();
            expect(session.decline).toHaveBeenCalledTimes(1);
            expect(session.accept).not.toHaveBeenCalled();
            expect(tables()).toHaveLength(0);
        });
    }

    it('closes a prompt whose trade moved on without it, and answers nothing', async () => {
        const { session, prompts } = setup();
        session.asked('t1');
        TestBed.tick();
        expect(prompts()[0].ref.isClosed).toBe(false);
        // The asker cancelled (or the machine's own askTimeoutMs ran out).
        session.liveSig.set(view('t1', 'cancelled'));
        TestBed.tick();
        await settle();
        expect(prompts()[0].ref.isClosed).toBe(true);
        expect(session.decline).not.toHaveBeenCalled();
        expect(session.accept).not.toHaveBeenCalled();
    });

    it("opens no table when the trade was over before Look's accept landed", async () => {
        const { session, prompts, tables } = setup();
        session.asked('t1');
        session.accept.mockImplementationOnce(async () => session.liveSig.set(view('t1', 'declined')));
        (prompts()[0].ref as FakeRef<TradeRequestAnswer>).close('look');
        await settle();
        expect(tables()).toHaveLength(0);
    });
});

describe('TradePromptService — the table', () => {
    async function asking() {
        const ui = setup();
        expect(await ui.service.request('p-teddi')).toBe('asked');
        const table = ui.tables()[0];
        return { ...ui, table, data: table.config.data as TradeDialogData };
    }

    it('opens the table at once on an ask that went out', async () => {
        const { session, tables, data } = await asking();
        expect(session.request).toHaveBeenCalledWith('p-teddi');
        expect(tables()).toHaveLength(1);
        expect(data.view().phase).toBe('asking');
    });

    it('opens nothing on a refused request, and hands the refusal back', async () => {
        const { service, session, opened } = setup();
        session.requestOutcome = 'trading';
        expect(await service.request('p-teddi')).toBe('trading');
        expect(opened).toHaveLength(0);
    });

    it("turns the table's actions into the session's calls", async () => {
        const { session, data } = await asking();
        session.liveSig.set(view('mine', 'open'));
        data.actions.setOffer([['oran_berry', 2]]);
        expect(session.offer).toHaveBeenCalledWith([['oran_berry', 2]]);
        data.actions.toggleReady();
        expect(session.ready).toHaveBeenCalledTimes(1);
        session.liveSig.set(view('mine', 'open', { myReady: true }));
        data.actions.toggleReady();
        expect(session.unready).toHaveBeenCalledTimes(1);
    });

    it('Cancel cancels and closes; the close is a dismiss', async () => {
        const { session, table, data } = await asking();
        data.actions.cancel();
        expect(session.cancel).toHaveBeenCalledTimes(1);
        expect(table.ref.isClosed).toBe(true);
        expect(session.dismiss).toHaveBeenCalledTimes(1);
    });

    it('Done closes; so does ESC — each a dismiss', async () => {
        const first = await asking();
        first.data.actions.done();
        expect(first.table.ref.isClosed).toBe(true);
        expect(first.session.dismiss).toHaveBeenCalledTimes(1);
        TestBed.resetTestingModule();

        const second = await asking();
        second.table.ref.close();
        expect(second.session.dismiss).toHaveBeenCalledTimes(1);
    });

    it('keeps showing how its trade ended once the session has moved on', async () => {
        const { session, data } = await asking();
        session.liveSig.set(view('mine', 'done'));
        expect(data.view().phase).toBe('done');
        session.liveSig.set(null);
        expect(data.view().phase).toBe('done');
    });

    it('a newer ask closes a finished table without dismissing the new trade', async () => {
        const { session, table, prompts } = await asking();
        session.liveSig.set(view('mine', 'done'));
        session.asked('t2');
        expect(table.ref.isClosed).toBe(true);
        expect(session.dismiss).not.toHaveBeenCalled();
        expect(prompts()).toHaveLength(1);
    });

    it('re-reads the bag when the phase changes', async () => {
        const { session, save } = await asking();
        await settle();
        const reads = save.getBag.mock.calls.length;
        session.liveSig.set(view('mine', 'escrowed', { handingOver: true }));
        TestBed.tick();
        expect(save.getBag.mock.calls.length).toBe(reads + 1);
    });
});

describe('TradePromptService — why a Trade button is off (doc 54 §6.1)', () => {
    it('is on when free, with no trade and room for another escrow', () => {
        expect(setup().service.blocked()).toBeNull();
    });

    it('is busy at a Play Yard table (the shared busy test)', () => {
        expect(setup({ busy: true }).service.blocked()).toBe('busy');
    });

    it('is trading while a trade is live', () => {
        const { service, session } = setup();
        session.liveSig.set(view('t1', 'open'));
        expect(service.blocked()).toBe('trading');
    });

    it('is pending-full at maxPending open escrows', () => {
        expect(setup({ pending: BALANCE.trade.maxPending - 1 }).service.blocked()).toBeNull();
        TestBed.resetTestingModule();
        expect(setup({ pending: BALANCE.trade.maxPending }).service.blocked()).toBe('pending-full');
    });

    it('passes Take them back straight to the session', async () => {
        const { service, session } = setup();
        await service.reclaim('t9');
        expect(session.reclaim).toHaveBeenCalledWith('t9');
    });
});

describe('TradePromptService — a restricted account (doc 100 §4.4)', () => {
    it('blocks every Trade button, whatever else is going on', () => {
        const { service, restriction } = setup({ busy: true });
        restriction.on.set(true);
        expect(service.blocked()).toBe('restricted');
    });

    it('calls off a trade still on the table when the restriction lands', async () => {
        const { session, restriction } = setup();
        session.liveSig.set(view('t1', 'open'));
        await settle();
        expect(session.cancel).not.toHaveBeenCalled();
        restriction.on.set(true);
        await settle();
        expect(session.cancel).toHaveBeenCalledTimes(1);
    });

    it('says on screen who asked, and why the answer was no', () => {
        const { session } = setup();
        session.onRestrictedAsk?.('Teddi');
        expect(TestBed.inject(ScreenNoticeService).current()).toMatchObject({
            text: 'Teddi asked to trade. Trades are closed while your account is restricted.',
            dismissLabel: 'OK',
        });
    });
});
