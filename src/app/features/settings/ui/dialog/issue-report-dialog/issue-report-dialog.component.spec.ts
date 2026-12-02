import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { TestBed } from '@angular/core/testing';
import { DialogRef } from '@angular/cdk/dialog';
import { LiveAnnouncer } from '@angular/cdk/a11y';
import { TranslationService } from '@singularity/ngx-utils';
import type { FeedbackOutcome } from '../../../../../core/services/crash-report/crash-report.service';
import {
    IssueReportService,
    type IssueReport,
} from '../../../services/issue-report/issue-report.service';
import { BALANCE } from '../../../../../shared/config/balance.config';
import { IssueReportDialogComponent } from './issue-report-dialog.component';

/**
 * The issue report dialog (doc 51 §6), rendered against the REAL English
 * pack: it says "sent" only when the send said so, and a blocked or
 * unavailable send says which, and offers the same report to copy.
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

const transStub = {
    instant: (key: string, params?: Record<string, unknown>) => {
        const text = lookup(key);
        if (typeof text !== 'string') throw new Error(`missing en.json key: ${key}`);
        return text.replace(/\{\{(\w+)\}\}/g, (_m, name: string) => String(params?.[name] ?? ''));
    },
};

const REPORT: IssueReport = {
    message: 'It froze on B4F',
    summary: {
        build: 'dev',
        reportTag: '3fa9c2e1',
        party: { active: true, size: 2 },
        inWorld: false,
        location: 'dungeon',
        floor: 4,
        isHost: false,
        links: [],
        hostChanges: 0,
        desyncs: 1,
        recoveries: 0,
        connectivity: { routes: [], localCandidates: [], turn: null, rejoin: null },
        intentDelivery: { pending: 0, oldestAgeMs: 0, maxTries: 0, resends: 0, giveUps: 0, buffered: 0 },
        turnClock: { round: 4, waitingOn: 1, waitedMs: 2_000 },
        health: {
            rates: [],
            buffered: [],
            drops: { graceful: 0, 'ice-disconnected': 0, 'ice-failed': 0, unbound: 0, stalled: 0 },
            rejoins: { rejoining: 0, rejoined: 0, empty: 0, offline: 0, full: 0 },
            rejoinHistory: [],
            degraded: { tripped: [], active: [] },
        },
        world: { state: 'off', reason: null, unavailable: null, transitions: [] },
        attempts: [],
        log: { entries: 0, dropped: 0, sessionMs: 0, traffic: { party: { send: 0, recv: 0 }, world: { send: 0, recv: 0 } } },
    },
    log: [],
};

function fakeReports(outcome: FeedbackOutcome) {
    return {
        prepare: vi.fn(async (message: string) => ({ ...REPORT, message })),
        send: vi.fn(async (): Promise<FeedbackOutcome> => outcome),
        text: vi.fn((report: IssueReport) => `REPORT:${report.message}`),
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

function render(outcome: FeedbackOutcome) {
    const reports = fakeReports(outcome);
    const close = vi.fn();
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
        providers: [
            { provide: IssueReportService, useValue: reports },
            { provide: DialogRef, useValue: { close } },
            { provide: TranslationService, useValue: transStub },
        ],
    });
    const fixture = TestBed.createComponent(IssueReportDialogComponent);
    fixture.detectChanges();
    const root = fixture.nativeElement as HTMLElement;
    const button = (cls: string) => root.querySelector<HTMLButtonElement>(`button.${cls}`);
    const type = (text: string) => {
        const box = root.querySelector<HTMLTextAreaElement>('#issue-report-message')!;
        box.value = text;
        box.dispatchEvent(new Event('input'));
        fixture.detectChanges();
    };
    const sendAndSettle = async () => {
        button('send-report')!.click();
        fixture.detectChanges();
        await settle();
        fixture.detectChanges();
    };
    return { fixture, root, reports, close, button, type, sendAndSettle };
}

describe('issue report dialog', () => {
    it('labels the box, bounds it, and says exactly what goes with the message', () => {
        const { root, button } = render('sent');
        const box = root.querySelector<HTMLTextAreaElement>('textarea#issue-report-message')!;
        expect(root.querySelector('label[for="issue-report-message"]')?.textContent).toContain('What happened?');
        expect(box.getAttribute('maxlength')).toBe(String(BALANCE.issueReportMaxChars));
        expect(box.getAttribute('aria-describedby')).toBe('issue-report-count issue-report-what');
        const what = root.querySelector('#issue-report-what')!.textContent!;
        expect(what).toContain('multiplayer log');
        expect(what).toContain('No names, no chat');
        // A pad cannot type: Send is live with the box empty.
        expect(button('send-report')!.disabled).toBe(false);
        expect(button('copy-report')).toBeNull();
    });

    it('sent: sends what was typed, says so, and hands focus to the frame\'s X', async () => {
        const { root, reports, button, type, sendAndSettle, close } = render('sent');
        type('It froze on B4F');
        expect(root.querySelector('#issue-report-count')?.textContent).toContain('15 / 1000');
        await sendAndSettle();

        expect(reports.prepare).toHaveBeenCalledWith('It froze on B4F');
        expect(reports.send).toHaveBeenCalledOnce();
        const status = root.querySelector('.status[data-phase="sent"]')!;
        expect(status.getAttribute('role')).toBe('status');
        expect(status.textContent).toContain('Report sent');
        expect(button('send-report')).toBeNull();
        expect(button('copy-report')).toBeNull();
        // Sent leaves nothing to do but close, and closing is the X's.
        expect(root.querySelectorAll('button:not([data-pmd-frame-close])')).toHaveLength(0);
        expect(document.activeElement).toBe(button('frame-close'));

        button('frame-close')!.click();
        expect(close).toHaveBeenCalledWith();
    });

    it('blocked: says it was not sent, offers a retry and the copy, never "sent"', async () => {
        const writeText = vi.fn((_text: string) => Promise.resolve());
        const restore = stubClipboard(writeText);
        try {
            const { root, reports, button, type, sendAndSettle, fixture } = render('blocked');
            type('Desync on B2F');
            await sendAndSettle();

            const status = root.querySelector('.status[data-phase="blocked"]')!;
            expect(status.getAttribute('role')).toBe('alert');
            expect(status.textContent).toContain('could not be sent');
            expect(root.textContent).not.toContain('Report sent');
            expect(button('send-report')!.textContent).toContain('Try again');

            const announce = vi.spyOn(TestBed.inject(LiveAnnouncer), 'announce').mockResolvedValue();
            button('copy-report')!.click();
            await settle();
            fixture.detectChanges();
            // The same report that was tried, not a fresh one.
            expect(reports.prepare).toHaveBeenCalledOnce();
            expect(writeText).toHaveBeenCalledWith('REPORT:Desync on B2F');
            const line = root.querySelector('.copy-status')!;
            expect(line.textContent).toContain('Report copied');
            // Announced through LiveAnnouncer, so the line is no live region of its own.
            expect(line.hasAttribute('role')).toBe(false);
            expect(announce).toHaveBeenCalledExactlyOnceWith(line.textContent!.trim(), 'polite');
        } finally {
            restore();
        }
    });

    it('unavailable: says this build cannot send, drops Send, and falls back to a box when the clipboard refuses', async () => {
        const restore = stubClipboard(() => Promise.reject(new Error('denied')));
        try {
            const { root, button, sendAndSettle, fixture, close } = render('unavailable');
            await sendAndSettle();

            const status = root.querySelector('.status[data-phase="unavailable"]')!;
            expect(status.getAttribute('role')).toBe('alert');
            expect(status.textContent).toContain('cannot send reports');
            expect(root.textContent).not.toContain('Report sent');
            expect(button('send-report')).toBeNull();
            expect(document.activeElement).toBe(button('copy-report'));

            button('copy-report')!.click();
            await settle();
            fixture.detectChanges();
            const fallback = root.querySelector<HTMLTextAreaElement>('textarea#issue-report-text')!;
            expect(fallback.readOnly).toBe(true);
            expect(root.querySelector('.copy-status')?.textContent).toContain("Couldn't copy automatically");
            expect(fallback.value).toBe('REPORT:');
            expect(root.querySelector('label[for="issue-report-text"]')).not.toBeNull();

            button('frame-close')!.click();
            expect(close).toHaveBeenCalledWith();
        } finally {
            restore();
        }
    });

    it('a send that throws reads as not sent', async () => {
        const { root, reports, sendAndSettle } = render('sent');
        reports.send.mockRejectedValueOnce(new Error('boom'));
        await sendAndSettle();
        expect(root.querySelector('.status[data-phase="blocked"]')).not.toBeNull();
        expect(root.textContent).not.toContain('Report sent');
    });

    it('has every key it uses in en, es and ja', () => {
        const source = readFileSync(
            join(PACK_DIR, '../../src/app/features/settings/ui/dialog/issue-report-dialog/issue-report-dialog.component.ts'),
            'utf-8',
        );
        const keys = new Set([...source.matchAll(/'(story\.issueReport\.[A-Za-z.]+)'/g)].map(m => m[1]));
        expect(keys.size).toBeGreaterThan(12);
        for (const [lang, tree] of Object.entries(PACKS)) {
            for (const key of keys) expect(typeof lookup(key, tree), `${lang}: ${key}`).toBe('string');
        }
    });
});
