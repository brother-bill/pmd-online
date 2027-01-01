import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ApplicationRef } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { DialogRef } from '@angular/cdk/dialog';
import { LibGamepadButton, LibGamepadService, pressActivationKey } from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';
import { BUG_REPORT_LIMITS, type BugReportConnection, type BugReportKind } from '@singularity/pmd-contracts';
import { DialogService } from '../../../../../core/services/dialog/dialog.service';
import { ONLINE_FEATURES } from '../../../../../shared/lib/http/online-features';
import {
    BUG_REPORT_GUEST,
    BugReportService,
    type BugReportOutcome,
    type PreparedBugReport,
} from '../../../services/bug-report/bug-report.service';
import {
    buildBugReportDiagnostics,
    buildBugReportRequest,
    type BugReportInput,
} from '../../../services/bug-report/bug-report-payload';
import { IssueReportDialogComponent } from './issue-report-dialog.component';

/**
 * "Report a bug" (#6342), rendered against the REAL English pack over a
 * stand-in `BugReportService` whose reports are built by the real payload
 * builder: the kind picker, the box, "What gets sent" (exactly the
 * payload's values), the privacy line and Send, by keyboard and by pad, and
 * what each outcome says and where it leaves focus.
 */

const PACK_DIR = ['public/i18n', 'apps/pmd-online/public/i18n']
    .map(path => join(process.cwd(), path))
    .find(existsSync)!;
const pack = (lang: string) =>
    JSON.parse(readFileSync(join(PACK_DIR, `${lang}.json`), 'utf-8')) as Record<string, unknown>;
const PACKS = { en: pack('en'), es: pack('es'), ja: pack('ja') };

function lookup(key: string, tree: Record<string, unknown> = PACKS.en): unknown {
    let node: unknown = tree;
    for (const part of key.split('.')) node = (node as Record<string, unknown> | undefined)?.[part];
    return node;
}

const en = (key: string, params?: Record<string, unknown>): string => {
    const text = lookup(key);
    if (typeof text !== 'string') throw new Error(`missing en.json key: ${key}`);
    return text.replace(/\{\{(\w+)\}\}/g, (_m, name: string) => String(params?.[name] ?? ''));
};
const transStub = { instant: en };

const BASE_INPUT: BugReportInput = {
    version: '2026.12.12',
    revision: 'a1b2c3d',
    sceneKey: 'DungeonScene',
    location: 'dungeon',
    chat: { unlocked: true, ui: 'show' },
    holds: null,
    run: { dungeonId: 'tiny-woods', floor: 4, runId: 'run-7f3a', itemsCarried: 12, inParty: true },
    signedIn: true,
    lastSyncedAt: '2026-12-12T17:00:00.000Z',
    pendingLocalChanges: true,
    errors: [
        { at: '2026-12-12T17:01:00.000Z', where: 'save-sync', message: 'quota exceeded' },
        { at: '2026-12-12T17:02:00.000Z', where: 'world', message: 'mail me at someone@example.com' },
    ],
    device: {
        userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0.0.0 Safari/537.36',
        viewport: { w: 1600, h: 900 },
        dpr: 1.5,
        touch: false,
        coarse: false,
        language: 'en',
    },
    connection: null,
};

/** A party of three after one recorded join, one link relayed: what the Connection row sums up. */
const CONNECTION: BugReportConnection = {
    reportTag: '0a1b2c3d',
    party: { active: true, size: 3 },
    inWorld: true,
    location: 'dungeon',
    floor: 4,
    isHost: false,
    links: [
        { room: 'party', peer: 'P1', samples: 3, medianMs: 90, jitterMs: 8, route: 'direct-nat', relayProtocol: null, session: null },
        { room: 'party', peer: 'P2', samples: 3, medianMs: 190, jitterMs: 20, route: 'relayed', relayProtocol: 'tcp', session: null },
    ],
    hostChanges: 0,
    desyncs: 0,
    recoveries: 0,
    connectivity: { routes: [], localCandidates: [], turn: true, rejoin: null },
    intentDelivery: null,
    turnClock: null,
    health: {
        rates: [],
        buffered: [],
        drops: { graceful: 0, 'ice-disconnected': 0, 'ice-failed': 0, unbound: 0, stalled: 0 },
        rejoins: { rejoining: 0, rejoined: 0, empty: 0, offline: 0, full: 0 },
        rejoinHistory: [],
        degraded: { tripped: [], active: [] },
    },
    world: { state: 'in', reason: null, unavailable: null, transitions: [] },
    attempts: [{
        ordinal: 1, intent: 'join', state: 'ended', startedAt: null, endedAt: null, measuredAt: null, sockets: null,
        turn: 'ok', connectedPeers: 2, failure: null, signalingMs: 900, observerAvailable: true, connections: [],
    }],
    log: { entries: 9, dropped: 0, sessionMs: 9_000, traffic: { party: { send: 4, recv: 5 }, world: { send: 0, recv: 0 } } },
    round: null,
    recentEvents: [],
};

/** A report as `BugReportService.prepare` makes one, from the real builder. */
function prepared(kind: BugReportKind, text: string, input: BugReportInput, userId: number | null): PreparedBugReport {
    const request = buildBugReportRequest(kind, text, buildBugReportDiagnostics(input));
    const d = request.diagnostics;
    return {
        request,
        owner: { version: 1, userId, signedIn: userId !== null },
        preview: [
            { field: 'account', value: userId === null ? BUG_REPORT_GUEST : String(userId) },
            { field: 'kind', value: request.kind },
            { field: 'text', value: request.text ?? '' },
            { field: 'build', value: JSON.stringify(d.build) },
            { field: 'screen', value: JSON.stringify(d.screen) },
            { field: 'run', value: JSON.stringify(d.run) },
            { field: 'sync', value: JSON.stringify(d.sync) },
            { field: 'errors', value: JSON.stringify(d.errors) },
            { field: 'device', value: JSON.stringify(d.device) },
            { field: 'connection', value: JSON.stringify(d.connection ?? null) },
        ],
    };
}

interface FakeState {
    input: BugReportInput;
    userId: number | null;
}

function fakeReports(outcome: BugReportOutcome, state: FakeState) {
    return {
        state,
        prepare: vi.fn(async (kind: BugReportKind, text: string) => prepared(kind, text, state.input, state.userId)),
        send: vi.fn(async (_report: PreparedBugReport): Promise<BugReportOutcome> => outcome),
    };
}

function stubClipboard(writeText: (text: string) => Promise<void>): () => void {
    const previous = Object.getOwnPropertyDescriptor(navigator, 'clipboard');
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
    return () => {
        if (previous) Object.defineProperty(navigator, 'clipboard', previous);
        else Reflect.deleteProperty(navigator, 'clipboard');
    };
}

/** A macrotask: every promise the send or the copy chained has settled by then. */
const settle = () => new Promise<void>(resolve => setTimeout(resolve, 0));

function configure(outcome: BugReportOutcome, state: Partial<FakeState> = {}, online = true) {
    const reports = fakeReports(outcome, { input: BASE_INPUT, userId: 42, ...state });
    const close = vi.fn();
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
        providers: [
            { provide: BugReportService, useValue: reports },
            { provide: DialogRef, useValue: { close } },
            { provide: TranslationService, useValue: transStub },
            { provide: ONLINE_FEATURES, useValue: online },
        ],
    });
    return { reports, close };
}

/** Renders the dialog and lets its first `prepare` answer, so the rows are up. */
async function render(outcome: BugReportOutcome, state: Partial<FakeState> = {}, online = true) {
    const { reports, close } = configure(outcome, state, online);
    const fixture = TestBed.createComponent(IssueReportDialogComponent);
    fixture.detectChanges();
    const root = fixture.nativeElement as HTMLElement;
    const button = (cls: string) => root.querySelector<HTMLButtonElement>(`button.${cls}`);
    const kindButton = (kind: BugReportKind) => root.querySelector<HTMLButtonElement>(`button.kind[data-kind="${kind}"]`)!;
    const row = (field: string) => root.querySelector<HTMLElement>(`.preview .row[data-field="${field}"]`);
    const type = (text: string) => {
        const box = root.querySelector<HTMLTextAreaElement>('#issue-report-message')!;
        box.value = text;
        box.dispatchEvent(new Event('input'));
        fixture.detectChanges();
    };
    const flush = async () => {
        fixture.detectChanges();
        await settle();
        fixture.detectChanges();
    };
    const sendAndSettle = async () => {
        button('send-report')!.click();
        await flush();
    };
    await flush();
    return { fixture, root, reports, close, button, kindButton, row, type, flush, sendAndSettle };
}

const text = (el: Element | null | undefined) => (el?.textContent ?? '').replace(/\s+/g, ' ').trim();

describe('report a bug dialog', () => {
    describe('the form', () => {
        it('reads top to bottom: title, kind, box, what gets sent, the privacy line, Send', async () => {
            const { root, button } = await render({ outcome: 'sent', ticketId: 1 });
            expect(text(root.querySelector('h2'))).toBe('Report a bug');

            const group = root.querySelector<HTMLElement>('[role="group"]')!;
            const labelId = group.getAttribute('aria-labelledby')!;
            expect(text(root.querySelector(`#${labelId}`))).toBe('What is it?');
            const kinds = [...group.querySelectorAll<HTMLButtonElement>('button.kind')];
            expect(kinds.map(k => text(k))).toEqual(['Bug', 'Idea', 'Question']);
            expect(kinds.map(k => k.getAttribute('aria-pressed'))).toEqual(['true', 'false', 'false']);
            for (const k of kinds) {
                expect(k.hasAttribute('libgamebtn')).toBe(true);
                expect(k.getAttribute('variant')).toBe('card');
            }

            const box = root.querySelector<HTMLTextAreaElement>('textarea#issue-report-message')!;
            expect(text(root.querySelector('label[for="issue-report-message"]'))).toContain('(optional)');
            // It opens on the box (Bug already pressed): the commonest report is typed at once.
            expect(box.hasAttribute('cdkfocusinitial')).toBe(true);
            expect(box.getAttribute('maxlength')).toBe(String(BUG_REPORT_LIMITS.textMaxChars));

            expect(text(root.querySelector('#issue-report-preview-heading'))).toBe('What gets sent');
            expect(text(root.querySelector('.privacy'))).toBe(en('story.issueReport.privacy'));

            // A pad cannot type: Send is live with the box empty.
            expect(button('send-report')!.disabled).toBe(false);
            expect(text(button('send-report'))).toBe('Send report');
            expect(button('copy-report')).toBeNull();

            // Document order is the reading order and the Tab order.
            const parts = ['kinds', 'message', 'preview', 'privacy', 'send-report'];
            const order = [...root.querySelectorAll(parts.map(part => `.${part}`).join(', '))]
                .map(el => parts.find(part => el.classList.contains(part)));
            expect(order).toEqual(['kinds', 'message', 'preview', 'privacy', 'send-report']);
        });

        it('the preview shows exactly the payload\'s values', async () => {
            const { root, row, reports } = await render({ outcome: 'sent', ticketId: 1 });
            const report = await (reports.prepare.mock.results[0].value as Promise<PreparedBugReport>);
            const d = report.request.diagnostics;

            expect([...root.querySelectorAll('.preview .row')].map(r => r.getAttribute('data-field')))
                .toEqual(['account', 'build', 'screen', 'run', 'sync', 'errors', 'device', 'connection']);
            expect(text(row('account')?.querySelector('dt'))).toBe('Account');
            expect(text(row('account')?.querySelector('dd'))).toBe('#42');
            expect(text(row('build')?.querySelector('dd'))).toBe(`${d.build.version} (${d.build.revision})`);
            expect(text(row('screen')?.querySelector('dd'))).toBe(`${d.screen.scene} · ${d.screen.location}`);
            const run = d.run!;
            expect(text(row('run')?.querySelector('dd'))).toBe(
                `${run.dungeonId}, floor ${run.floor}, ${run.itemsCarried} items carried, in a party (run ${run.runId})`,
            );
            expect(text(row('sync')?.querySelector('dd'))).toBe(
                `Last upload: ${d.sync.lastUploadAt}. Changes not uploaded yet: yes.`,
            );
            // The errors as filed: scrubbed, one item each.
            const errors = [...row('errors')!.querySelectorAll('li')].map(li => text(li));
            expect(errors).toEqual(d.errors.map(e => `${e.where}: ${e.message}`));
            expect(errors.join(' ')).not.toContain('someone@example.com');
            expect(errors.join(' ')).toContain('[email]');
            const dev = d.device;
            expect(text(row('device')?.querySelector('dd'))).toBe(
                `${dev.browser} on ${dev.os}, desktop, ${dev.viewport.w}×${dev.viewport.h} at ${dev.dpr}×, touch: no, language: ${dev.language}`,
            );
            // Nothing online this session: the section is null, and the row says so.
            expect(d.connection).toBeNull();
            expect(text(row('connection')?.querySelector('dt'))).toBe('Connection');
            expect(text(row('connection')?.querySelector('dd'))).toBe('No online connection this session');
        });

        it('the Connection row sums up the section that is sent: party size, worst route, attempts recorded', async () => {
            const { row, reports } = await render({ outcome: 'sent', ticketId: 1 }, { input: { ...BASE_INPUT, connection: CONNECTION } });
            const report = await (reports.prepare.mock.results[0].value as Promise<PreparedBugReport>);
            expect(report.request.diagnostics.connection).toEqual(CONNECTION);
            expect(text(row('connection')?.querySelector('dd'))).toBe(
                'Party size 3, worst route: relayed, join attempts recorded: 1',
            );
        });

        it('waits for the report before showing rows, and an older answer never replaces a newer one', async () => {
            const { reports } = configure({ outcome: 'rate-limited' });
            let first!: (report: PreparedBugReport) => void;
            reports.prepare.mockImplementationOnce(() => new Promise<PreparedBugReport>(resolve => (first = resolve)));
            const fixture = TestBed.createComponent(IssueReportDialogComponent);
            fixture.detectChanges();
            const root = fixture.nativeElement as HTMLElement;
            expect(root.querySelector('.preview')).toBeNull();

            // Send prepares again, and that one answers first.
            reports.state.input = { ...BASE_INPUT, connection: CONNECTION };
            root.querySelector<HTMLButtonElement>('button.send-report')!.click();
            await settle();
            fixture.detectChanges();
            // The open's report, read before the party showed up, answers late.
            first(prepared('bug', '', BASE_INPUT, 42));
            await settle();
            fixture.detectChanges();
            const shown = root.querySelector('.preview .row[data-field="connection"] dd');
            expect(text(shown)).toBe('Party size 3, worst route: relayed, join attempts recorded: 1');
            expect(reports.send.mock.calls[0][0].request.diagnostics.connection).toEqual(CONNECTION);
        });

        it('a guest outside a dungeon, never uploaded and with no errors, says so', async () => {
            const { row } = await render({ outcome: 'sent', ticketId: 1 }, {
                userId: null,
                input: { ...BASE_INPUT, run: null, signedIn: false, lastSyncedAt: null, pendingLocalChanges: false, errors: [] },
            });
            expect(text(row('account')?.querySelector('dd'))).toBe('Guest');
            expect(text(row('run')?.querySelector('dd'))).toBe('Not in a dungeon');
            expect(text(row('sync')?.querySelector('dd'))).toBe('Last upload: never. Changes not uploaded yet: no.');
            expect(text(row('errors')?.querySelector('dd'))).toBe('None');
        });

        it('re-reads the report at Send: what is filed is the game at the press, and the rows follow it', async () => {
            const { reports, row, kindButton, type, sendAndSettle, fixture } = await render({ outcome: 'rate-limited' });
            expect(reports.prepare).toHaveBeenCalledExactlyOnceWith('bug', '');

            kindButton('idea').click();
            fixture.detectChanges();
            type('More fishing spots');
            reports.state.input = { ...BASE_INPUT, run: { ...BASE_INPUT.run!, floor: 9 } };
            await sendAndSettle();

            expect(reports.prepare).toHaveBeenLastCalledWith('idea', 'More fishing spots');
            const filed = reports.send.mock.calls[0][0];
            expect(filed).toBe(await reports.prepare.mock.results[1].value);
            expect(filed.request.kind).toBe('idea');
            expect(filed.request.text).toBe('More fishing spots');
            expect(text(row('run')?.querySelector('dd'))).toContain('floor 9');
        });

        it('the community build offers nothing to send', async () => {
            const { root, reports, button } = await render({ outcome: 'sent', ticketId: 1 }, {}, false);
            expect(root.querySelector('app-online-unavailable')).not.toBeNull();
            expect(reports.prepare).not.toHaveBeenCalled();
            expect(button('send-report')).toBeNull();
            expect(root.querySelector('.kinds')).toBeNull();
        });
    });

    describe('keyboard', () => {
        it('Enter and Space press a kind, and the pressed card moves', async () => {
            const { kindButton, fixture } = await render({ outcome: 'sent', ticketId: 1 });
            kindButton('idea').focus();
            pressActivationKey(kindButton('idea'), 'Enter');
            fixture.detectChanges();
            expect(kindButton('idea').getAttribute('aria-pressed')).toBe('true');
            expect(kindButton('bug').getAttribute('aria-pressed')).toBe('false');

            kindButton('question').focus();
            pressActivationKey(kindButton('question'), ' ');
            fixture.detectChanges();
            expect(kindButton('question').getAttribute('aria-pressed')).toBe('true');
            expect(kindButton('idea').getAttribute('aria-pressed')).toBe('false');
        });

        it.each([['Enter'], [' ']] as const)('%j on Send sends the chosen kind', async key => {
            const { reports, kindButton, button, fixture, flush } = await render({ outcome: 'sent', ticketId: 9 });
            pressActivationKey(kindButton('question'), 'Enter');
            fixture.detectChanges();
            button('send-report')!.focus();
            pressActivationKey(button('send-report')!, key);
            await flush();
            expect(reports.send).toHaveBeenCalledOnce();
            expect(reports.send.mock.calls[0][0].request.kind).toBe('question');
        });
    });

    describe('controller', () => {
        let restoreVisibility: () => void;

        beforeEach(() => {
            // jsdom lays nothing out; the pad walks controls with an offsetParent.
            const descriptor = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'offsetParent');
            Object.defineProperty(HTMLElement.prototype, 'offsetParent', {
                configurable: true, get(this: HTMLElement) { return this.parentElement; },
            });
            restoreVisibility = () => {
                if (descriptor) Object.defineProperty(HTMLElement.prototype, 'offsetParent', descriptor);
            };
        });

        afterEach(() => {
            TestBed.inject(DialogService).closeAll();
            document.querySelectorAll('.cdk-overlay-container').forEach(node => node.remove());
            restoreVisibility();
        });

        it('the pad walks kind, box, Send, and A presses', async () => {
            const { reports } = configure({ outcome: 'sent', ticketId: 31 });
            const dialogs = TestBed.inject(DialogService);
            const tick = () => TestBed.inject(ApplicationRef).tick();
            const pad = (b: number) => {
                const gamepad = TestBed.inject(LibGamepadService);
                gamepad.setVirtualButton(b, true);
                gamepad.setVirtualButton(b, false);
                tick();
            };
            dialogs.open(IssueReportDialogComponent);
            tick();
            await settle();
            tick();
            const pane = document.querySelector<HTMLElement>('cdk-dialog-container')!;
            const kind = (k: BugReportKind) => pane.querySelector<HTMLButtonElement>(`button.kind[data-kind="${k}"]`)!;
            const box = pane.querySelector<HTMLTextAreaElement>('#issue-report-message')!;
            const send = pane.querySelector<HTMLButtonElement>('button.send-report')!;

            // Where it opens (the box) is CDK's, pinned with layout in
            // issue-report-shortcut.component.spec.ts; start the walk there.
            box.focus();
            pad(LibGamepadButton.DPAD_UP);
            pad(LibGamepadButton.DPAD_UP);
            pad(LibGamepadButton.DPAD_UP);
            expect(document.activeElement).toBe(kind('bug'));
            pad(LibGamepadButton.DPAD_DOWN);
            expect(document.activeElement).toBe(kind('idea'));
            pad(LibGamepadButton.A);
            expect(kind('idea').getAttribute('aria-pressed')).toBe('true');
            pad(LibGamepadButton.DPAD_DOWN);
            expect(document.activeElement).toBe(kind('question'));
            pad(LibGamepadButton.DPAD_DOWN);
            expect(document.activeElement).toBe(box);
            pad(LibGamepadButton.DPAD_DOWN);
            expect(document.activeElement).toBe(send);
            pad(LibGamepadButton.A);
            await settle();
            tick();

            expect(reports.send).toHaveBeenCalledOnce();
            expect(reports.send.mock.calls[0][0].request.kind).toBe('idea');
            expect(text(pane.querySelector('.status[data-phase="sent"]'))).toBe('Report #31 sent. Thank you!');
        });
    });

    describe('outcomes', () => {
        it('sent: names the ticket, drops the form and Send, and hands focus to the frame\'s X', async () => {
            const { root, button, sendAndSettle, close } = await render({ outcome: 'sent', ticketId: 6400 });
            await sendAndSettle();
            const status = root.querySelector('.status[data-phase="sent"]')!;
            expect(status.getAttribute('role')).toBe('status');
            expect(text(status)).toBe('Report #6400 sent. Thank you!');
            expect(root.querySelector('.kinds')).toBeNull();
            expect(root.querySelector('#issue-report-message')).toBeNull();
            // Sent leaves nothing to do but close, and closing is the X's.
            expect(root.querySelectorAll('button:not([data-pmd-frame-close])')).toHaveLength(0);
            expect(document.activeElement).toBe(button('frame-close'));
            button('frame-close')!.click();
            expect(close).toHaveBeenCalledWith();
        });

        it('sent with no ticket number still says sent', async () => {
            const { root, sendAndSettle } = await render({ outcome: 'sent', ticketId: null });
            await sendAndSettle();
            expect(text(root.querySelector('.status[data-phase="sent"]'))).toBe('Report sent. Thank you!');
        });

        it.each([
            ['report-limit', 'story.issueReport.status.reportLimit'],
            ['rate-limited', 'story.issueReport.status.rateLimited'],
            ['offline', 'story.issueReport.status.offline'],
        ] as const)('%s: says so, keeps Send as Try again, and focus on it', async (outcome, key) => {
            const { root, button, sendAndSettle } = await render({ outcome });
            button('send-report')!.focus();
            await sendAndSettle();
            const status = root.querySelector(`.status[data-phase="${outcome}"]`)!;
            expect(status.getAttribute('role')).toBe('alert');
            expect(text(status)).toBe(en(key));
            expect(root.textContent).not.toContain('sent. Thank you');
            expect(text(button('send-report'))).toBe('Try again');
            expect(button('send-report')!.disabled).toBe(false);
            expect(button('copy-report')).toBeNull();
            expect(document.activeElement).toBe(button('send-report'));
        });

        it('fallback-sent: says it went to the developers\' error log, and focus goes to the X', async () => {
            const { root, button, sendAndSettle } = await render({ outcome: 'fallback-sent' });
            await sendAndSettle();
            const status = root.querySelector('.status[data-phase="fallback-sent"]')!;
            expect(status.getAttribute('role')).toBe('status');
            expect(text(status)).toBe("Report sent to the developers' error log. Thank you!");
            expect(button('send-report')).toBeNull();
            expect(document.activeElement).toBe(button('frame-close'));
        });

        it('fallback-copy: offers the report to copy, with focus on Copy, and a box when the clipboard refuses', async () => {
            const restore = stubClipboard(() => Promise.reject(new Error('denied')));
            try {
                const { root, button, sendAndSettle, fixture } = await render({ outcome: 'fallback-copy', text: 'kind: bug\ntext: x' });
                await sendAndSettle();
                const status = root.querySelector('.status[data-phase="fallback-copy"]')!;
                expect(status.getAttribute('role')).toBe('alert');
                expect(text(status)).toBe(en('story.issueReport.status.fallbackCopy'));
                expect(text(button('send-report'))).toBe('Try again');
                expect(document.activeElement).toBe(button('copy-report'));

                button('copy-report')!.click();
                await settle();
                fixture.detectChanges();
                const fallback = root.querySelector<HTMLTextAreaElement>('textarea#issue-report-text')!;
                expect(fallback.readOnly).toBe(true);
                expect(fallback.value).toBe('kind: bug\ntext: x');
                expect(text(root.querySelector('.copy-status'))).toContain("Couldn't copy automatically");
            } finally {
                restore();
            }
        });

        it('fallback-copy copies the outcome\'s text', async () => {
            const writeText = vi.fn((_text: string) => Promise.resolve());
            const restore = stubClipboard(writeText);
            try {
                const { root, button, sendAndSettle, fixture } = await render({ outcome: 'fallback-copy', text: 'REPORT TEXT' });
                await sendAndSettle();
                button('copy-report')!.click();
                await settle();
                fixture.detectChanges();
                expect(writeText).toHaveBeenCalledWith('REPORT TEXT');
                expect(text(root.querySelector('.copy-status'))).toContain('Report copied');
            } finally {
                restore();
            }
        });

        it('account-changed: prepares again and shows the new account before a resend', async () => {
            const { root, reports, row, sendAndSettle, button } = await render({ outcome: 'account-changed' });
            reports.state.userId = 77;
            await sendAndSettle();
            expect(reports.prepare).toHaveBeenCalledTimes(3);
            expect(text(row('account')?.querySelector('dd'))).toBe('#77');
            expect(text(root.querySelector('.status[data-phase="account-changed"]'))).toBe(en('story.issueReport.status.accountChanged'));
            expect(text(button('send-report'))).toBe('Try again');
        });

        it('a prepare that throws reads as not sent, with Send kept', async () => {
            const { root, reports, sendAndSettle, button } = await render({ outcome: 'sent', ticketId: 1 });
            reports.prepare.mockImplementationOnce(async () => { throw new Error('boom'); });
            await sendAndSettle();
            expect(reports.send).not.toHaveBeenCalled();
            // Nothing left, so the rows read at open still stand.
            expect(root.querySelector('.preview .row[data-field="account"]')).not.toBeNull();
            expect(root.querySelector('.status[data-phase="failed"]')?.getAttribute('role')).toBe('alert');
            expect(root.textContent).not.toContain('sent. Thank you');
            expect(text(button('send-report'))).toBe('Try again');
        });
    });

    it('has every key it uses in en, es and ja', () => {
        const source = readFileSync(
            join(PACK_DIR, '../../src/app/features/settings/ui/dialog/issue-report-dialog/issue-report-dialog.component.ts'),
            'utf-8',
        );
        const literal = [...source.matchAll(/'(story\.issueReport\.[A-Za-z.]+)'/g)].map(m => m[1]);
        const built = [
            ...['bug', 'idea', 'question'].map(k => `story.issueReport.kind.${k}`),
            ...['desktop', 'phone', 'tablet'].map(k => `story.issueReport.formFactor.${k}`),
            ...['account', 'build', 'screen', 'run', 'sync', 'errors', 'device', 'connection'].map(k => `story.issueReport.preview.${k}`),
            ...['direct-lan', 'direct-nat', 'relayed', 'unknown', 'none'].map(k => `story.issueReport.route.${k}`),
        ];
        const keys = new Set([...literal, ...built, 'bugReport.menu.label', 'bugReport.menu.hint']);
        expect(keys.size).toBeGreaterThan(40);
        for (const [lang, tree] of Object.entries(PACKS)) {
            for (const key of keys) expect(typeof lookup(key, tree), `${lang}: ${key}`).toBe('string');
        }
    });
});
