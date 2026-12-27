import { signal } from '@angular/core';
import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { TranslationService } from '@singularity/ngx-utils';
import { Subject } from 'rxjs';
import { enTranslation } from '../../../../testing/fakes/translation';
import { ServerClock } from '../../../core/services/clock/server-clock.service';
import { DialogService } from '../../../core/services/dialog/dialog.service';
import { BALANCE } from '../../../shared/config/balance.config';
import { dailyStatus, isDailyResult, type DailyRecord, type DailyResult } from '../lib/colosseum-daily';
import type { DailyStanding } from '../lib/colosseum-daily-board';
import { ColosseumDailyBoardService } from '../services/colosseum-daily-board.service';
import { ColosseumHudStore, type ColosseumHudActions } from '../services/colosseum-hud.store';
import { ColosseumRunService } from '../services/colosseum-run.service';
import { ColosseumDailyCardComponent } from './colosseum-daily-card.component';
import { ColosseumDailyBoardDialogComponent } from './dialog/colosseum-daily-board-dialog/colosseum-daily-board-dialog.component';

/**
 * The Daily Card on the start panel (doc 64 §16), over a stand-in run service
 * that answers from a record as the real one does: open, short of the fee,
 * closed by the cap, played today, and open again at the rollover. The start
 * through the real service is `colosseum-hud-run.component.spec.ts`'s.
 */

const DAY = '2026-12-22';
const NEXT_DAY = '2026-12-23';
const FEE = BALANCE.colosseum.entryFee;
const CHAMPION: DailyResult = { dayKey: DAY, code: 'C661', outcomes: ['W', 'W', 'L', 'W', 'W', 'W'], end: 'champion', paid: 4700 };
const LINE = 'Daily Card 2026-12-22 · C661 · W W L W W W · Champion · 4,700 Poké';

interface Mounted {
    fixture: ComponentFixture<ColosseumDailyCardComponent>;
    root: HTMLElement;
    today: ReturnType<typeof signal<string>>;
    money: ReturnType<typeof signal<number>>;
    gateOpen: ReturnType<typeof signal<boolean>>;
    startDaily: ReturnType<typeof vi.fn>;
    walkFocus: ReturnType<typeof vi.fn>;
    standing: ReturnType<typeof signal<DailyStanding | null>>;
    open: ReturnType<typeof vi.fn>;
    closed: Subject<void>;
}

function mount(record: DailyRecord = { day: null, best: null }): Mounted {
    const today = signal(DAY);
    const money = signal(500);
    const gateOpen = signal(true);
    const walkFocus = vi.fn();
    const standing = signal<DailyStanding | null>('waiting');
    const closed = new Subject<void>();
    const open = vi.fn(() => ({ closed }));
    TestBed.configureTestingModule({
        imports: [ColosseumDailyCardComponent],
        providers: [
            { provide: TranslationService, useValue: enTranslation() },
            { provide: ServerClock, useValue: { gameDay: today } },
            { provide: DialogService, useValue: { walkFocus, open, hasOpenDialogs: () => false } },
            { provide: ColosseumDailyBoardService, useValue: { standing } },
            {
                provide: ColosseumRunService,
                useValue: {
                    money,
                    gateOpen,
                    dailyStatus: () => dailyStatus(record, today()),
                    dailyToday: () => (isDailyResult(record.day) && record.day.dayKey === today() ? record.day : null),
                    dailyLatest: () => (isDailyResult(record.day) ? record.day : null),
                    dailyBest: () => record.best,
                },
            },
        ],
    });
    const startDaily = vi.fn(async () => true);
    TestBed.inject(ColosseumHudStore).bind({ startDaily } as Partial<ColosseumHudActions> as ColosseumHudActions);
    const fixture = TestBed.createComponent(ColosseumDailyCardComponent);
    const root = fixture.nativeElement as HTMLElement;
    document.body.appendChild(root);
    fixture.detectChanges();
    return { fixture, root, today, money, gateOpen, startDaily, walkFocus, standing, open, closed };
}

const q = <T extends HTMLElement = HTMLElement>(root: HTMLElement, id: string) => root.querySelector<T>(`[data-testid="colosseum-daily-${id}"]`);
const text = (root: HTMLElement, id: string) => q(root, id)?.textContent?.replace(/\s+/g, ' ').trim() ?? null;

describe('ColosseumDailyCardComponent (doc 64 §16)', () => {
    afterEach(() => {
        TestBed.resetTestingModule();
        document.body.innerHTML = '';
        vi.restoreAllMocks();
    });

    it('open: says what it is and its day, and its button names the fee and starts a daily through the store', async () => {
        const m = mount();
        expect(text(m.root, 'heading')).toBe(`Daily Card ${DAY}`);
        expect(m.root.textContent).toContain('One run a day, the same card for every player');
        const go = q<HTMLButtonElement>(m.root, 'start')!;
        expect(go.textContent!.trim()).toBe(`Pay ${FEE} P for the Daily Card`);
        expect(go.classList).toContain('lib-game-btn');
        expect(q(m.root, 'copy')).toBeNull();
        go.click();
        await m.fixture.whenStable();
        expect(m.startDaily).toHaveBeenCalledTimes(1);
    });

    it('says why there is no button when the fee is short, and when the cap has closed the gate', () => {
        const m = mount();
        m.money.set(FEE - 1);
        m.fixture.detectChanges();
        expect(q(m.root, 'start')).toBeNull();
        expect(text(m.root, 'short')).toBe(`You need ${FEE} P carried to take the Daily Card.`);
        // The cap is the reason that holds whatever the player carries.
        m.gateOpen.set(false);
        m.fixture.detectChanges();
        expect(q(m.root, 'start')).toBeNull();
        expect(q(m.root, 'short')).toBeNull();
        expect(text(m.root, 'closed')).toContain('the Daily Card is closed too');
    });

    it('played today: the bouts in words, how it ended, what it paid, and the best day', () => {
        const best: DailyResult = { ...CHAMPION, dayKey: '2026-12-01', outcomes: ['W', 'W', 'W', 'W', 'W', 'W'], paid: 5400 };
        const day: DailyResult = { dayKey: DAY, code: 'C661', outcomes: ['W', 'D', 'L', 'L'], end: 'hearts', paid: 25 };
        const { root } = mount({ day, best });
        expect(q(root, 'start')).toBeNull();
        expect(text(root, 'outcomes')).toBe('Bouts: won, drawn, lost, lost.');
        expect(text(root, 'end')).toBe('Out of hearts: Marowak pays half the purse, 25 P.');
        expect(text(root, 'best')).toBe('Best day 2026-12-01: W W W W W W · Champion · 5,400 P');
        // The letters are spelled out for a screen reader.
        expect(q(root, 'best')!.querySelector('[role="img"]')!.getAttribute('aria-label')).toBe('won, won, won, won, won, won');
        expect(root.textContent).toContain("That was today's one attempt.");
    });

    it('says so when today is the best day, and shows no result for an attempt it cannot find one for', () => {
        const { root } = mount({ day: CHAMPION, best: CHAMPION });
        expect(text(root, 'best')).toBe('This is your best day so far.');
        TestBed.resetTestingModule();
        const lost = mount({ day: { dayKey: DAY, code: 'C661', outcomes: ['W'] }, best: null });
        expect(q(lost.root, 'start')).toBeNull();
        expect(q(lost.root, 'line')).toBeNull();
        expect(lost.root.textContent).toContain("That was today's one attempt.");
    });

    it('Copy result copies the line in the text box, which is labeled, described in words and selected on focus', async () => {
        const writeText = vi.fn(async () => undefined);
        vi.stubGlobal('navigator', { ...globalThis.navigator, clipboard: { writeText } });
        const m = mount({ day: CHAMPION, best: CHAMPION });
        const line = q<HTMLTextAreaElement>(m.root, 'line')!;
        expect(line.value).toBe(LINE);
        expect(line.readOnly).toBe(true);
        expect(line.labels![0]!.textContent).toBe('Result to share');
        expect(document.getElementById(line.getAttribute('aria-describedby')!)!.textContent).toContain('won, won, lost, won, won, won');
        line.focus();
        expect([line.selectionStart, line.selectionEnd]).toEqual([0, LINE.length]);
        const copy = q<HTMLButtonElement>(m.root, 'copy')!;
        expect(copy.classList).toContain('lib-game-btn');
        copy.click();
        await m.fixture.whenStable();
        m.fixture.detectChanges();
        expect(writeText).toHaveBeenCalledWith(LINE);
        expect(text(m.root, 'copy-status')).toBe('Result copied.');
        vi.unstubAllGlobals();
    });

    it('opens again when the day rolls over with the panel up, and keeps the focus it held', () => {
        const m = mount({ day: CHAMPION, best: CHAMPION });
        expect(m.root.dataset['state']).toBe('done');
        q(m.root, 'copy')!.focus();
        m.today.set(NEXT_DAY);
        m.fixture.detectChanges();
        expect(m.root.dataset['state']).toBe('open');
        expect(text(m.root, 'heading')).toBe(`Daily Card ${NEXT_DAY}`);
        expect(q(m.root, 'line')).toBeNull();
        expect(document.activeElement).toBe(q(m.root, 'start'));
    });

    it('leaves focus alone at the rollover when it was elsewhere', () => {
        const m = mount({ day: CHAMPION, best: CHAMPION });
        const other = document.body.appendChild(document.createElement('button'));
        other.focus();
        m.today.set(NEXT_DAY);
        m.fixture.detectChanges();
        expect(q(m.root, 'start')).not.toBeNull();
        expect(document.activeElement).toBe(other);
    });

    it('the result says where it stands on the friends ranking, in every state', () => {
        const m = mount({ day: CHAMPION, best: CHAMPION });
        const words: Record<DailyStanding, string> = {
            counted: "This result is on your friends' ranking.",
            waiting: "This result is waiting to be sent to your friends' ranking.",
            guest: 'This result is not sent to a friends ranking, because you are not signed in.',
            banned: "This account is banned from online play, so your results are not on your friends' ranking.",
            frozen: "This account is under review, so your results are not on your friends' ranking until that is settled.",
            late: "This result was sent too late to count on your friends' ranking.",
            other: 'Your first result today is the one your friends see.',
        };
        for (const [standing, line] of Object.entries(words)) {
            m.standing.set(standing as DailyStanding);
            m.fixture.detectChanges();
            expect(text(m.root, 'standing')).toBe(line);
        }
        expect(q(m.root, 'standing')!.getAttribute('role')).toBe('status');
        // A build with no server has no ranking to stand on.
        m.standing.set(null);
        m.fixture.detectChanges();
        expect(text(m.root, 'standing')).toBe('');
    });

    it('Friends ranking opens it, before the card is played and after, with focus back on the button', () => {
        for (const record of [{ day: null, best: null }, { day: CHAMPION, best: CHAMPION }]) {
            const m = mount(record);
            const button = q<HTMLButtonElement>(m.root, 'ranking')!;
            expect(button.textContent!.trim()).toBe('Friends ranking');
            expect(button.classList).toContain('lib-game-btn');
            button.click();
            expect(m.open).toHaveBeenCalledExactlyOnceWith(ColosseumDailyBoardDialogComponent);
            m.closed.next();
            expect(document.activeElement).toBe(button);
            TestBed.resetTestingModule();
        }
    });

    it('beside the new card, says when the last one was sent too late, and nothing of one that was not', () => {
        const last: DailyResult = { ...CHAMPION, dayKey: '2026-12-19' };
        const late = mount({ day: { ...last, sent: 'late' }, best: last });
        expect(q(late.root, 'start')).not.toBeNull();
        expect(text(late.root, 'late')).toBe("Your Daily Card of 2026-12-19 was sent too late to count on your friends' ranking.");
        TestBed.resetTestingModule();
        expect(q(mount({ day: { ...last, sent: 'counted' }, best: last }).root, 'late')).toBeNull();
    });
});
