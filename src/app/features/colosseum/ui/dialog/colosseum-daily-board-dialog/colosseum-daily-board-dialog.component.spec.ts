import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { DialogRef } from '@angular/cdk/dialog';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { TranslationService } from '@singularity/ngx-utils';
import { FRIEND_LIMITS, type FriendBoardRow } from '@singularity/pmd-contracts';
import { Subject } from 'rxjs';
import { enText } from '../../../../../../testing/en-pack';
import { enTranslation } from '../../../../../../testing/fakes/translation';
import { FRIENDS_DIALOG } from '../../../../../core/dialogs/friends.dialog';
import { ServerClock } from '../../../../../core/services/clock/server-clock.service';
import { PMD_SCROLL_REGION_ATTR } from '../../../../../shared/components/dialog/pmd-dialog-frame/pmd-dialog-scroll.directive';
import { DialogService } from '../../../../../core/services/dialog/dialog.service';
import { onlineOnlyMark } from '../../../../../core/services/dialog/online-only';
import { UI_DIALOG_FILL_QUERY } from '../../../../../shared/config/ui-scale.config';
import type { AccountHold } from '../../../../../shared/lib/http/account-hold';
import { PlayerNoticesService } from '../../../../player-notices/services/player-notices.service';
import type { DailyDayResult } from '../../../lib/colosseum-daily';
import { dailyStanding } from '../../../lib/colosseum-daily-board';
import { ColosseumDailyBoardService, type DailyBoardAnswer } from '../../../services/colosseum-daily-board.service';
import { ColosseumRunService } from '../../../services/colosseum-run.service';
import { ColosseumDailyBoardDialogComponent } from './colosseum-daily-board-dialog.component';

/**
 * The friends ranking (doc 64 §16.7.7) in the English that ships: every state
 * of the section's table, today's results held back until the player's own run
 * has ended, and a card that differs under its own heading.
 */

const TODAY = '2026-12-22';
const YESTERDAY = '2026-12-21';
const MINE: DailyDayResult = { dayKey: TODAY, code: 'C661', outcomes: ['W', 'W', 'L', 'W', 'W', 'W'], end: 'champion', paid: 4700, sent: 'counted' };

const row = (over: Partial<FriendBoardRow>): FriendBoardRow => ({
    rank: 1, userId: 1, you: false, alias: 'Misty', aliasAvatar: 'staryu', code: 'C661', outcomes: ['W', 'D', 'L', 'L'], end: 'hearts', paid: 25, ...over,
});
const MISTY = row({ rank: 2 });
const ASH = row({ userId: 2, you: true, alias: 'Ash', outcomes: MINE.outcomes.slice() as FriendBoardRow['outcomes'], end: 'champion', paid: 4700 });
const BROCK = row({ userId: 3, alias: 'Brock', code: 'AAAA', outcomes: [], end: 'cashOut', paid: 0 });

const answer = (rows: FriendBoardRow[], friends = 3): DailyBoardAnswer => ({
    kind: 'board', board: { board: 'colosseum-daily', key: TODAY, rows, friends },
});

interface Options {
    latest?: DailyDayResult | null;
    hold?: AccountHold | null;
    ban?: boolean;
}

async function render(answers: DailyBoardAnswer[], { latest = null, hold = null, ban = false }: Options = {}) {
    const dailyLatest = signal(latest);
    const calls: string[] = [];
    const board = vi.fn(async (key: string): Promise<DailyBoardAnswer> => {
        calls.push(key);
        return answers.shift() ?? { kind: 'unavailable' };
    });
    const sendOwed = vi.fn(async () => { calls.push('send'); });
    const friendsClosed = new Subject<void>();
    const openDialog = vi.fn(() => ({ closed: friendsClosed }));
    TestBed.configureTestingModule({
        imports: [ColosseumDailyBoardDialogComponent],
        providers: [
            { provide: DialogRef, useValue: { close: vi.fn(), config: {} } },
            { provide: TranslationService, useValue: enTranslation() },
            { provide: ServerClock, useValue: { now: () => new Date('2026-12-22T17:00:00Z') } },
            { provide: PlayerNoticesService, useValue: { standing: () => ({ ban: ban ? {} : null }) } },
            { provide: ColosseumRunService, useValue: { dailyLatest, dailyCode: () => 'C661' } },
            {
                provide: ColosseumDailyBoardService,
                useValue: { board, sendOwed, hold: () => hold, standing: (result: DailyDayResult) => dailyStanding(result, true, hold) },
            },
        ],
    });
    // The frame reads the real service; only the friends list is a stand-in.
    vi.spyOn(TestBed.inject(DialogService), 'openDialog').mockImplementation(openDialog as never);
    const fixture = TestBed.createComponent(ColosseumDailyBoardDialogComponent);
    const host = fixture.nativeElement as HTMLElement;
    document.body.appendChild(host);
    const settle = async () => {
        for (let i = 0; i < 3; i++) {
            await fixture.whenStable();
            fixture.detectChanges();
        }
    };
    fixture.detectChanges();
    const byId = <T extends HTMLElement>(id: string) => host.querySelector<T>(`[data-testid="colosseum-daily-board-${id}"]`);
    const text = (id: string) => byId(id)?.textContent?.replace(/\s+/g, ' ').trim() ?? null;
    const loading = text('state');
    await settle();
    /** Each table row as its cells, a heading row as its one. */
    const table = () => [...host.querySelectorAll('tbody tr')].map(tr => [...tr.children].map(cell => cell.textContent!.trim()));
    return { fixture, host, byId, text, table, settle, loading, calls, board, sendOwed, dailyLatest, friendsClosed, openDialog };
}

afterEach(() => {
    TestBed.resetTestingModule();
    document.body.innerHTML = '';
    vi.restoreAllMocks();
});

describe('ColosseumDailyBoardDialogComponent (doc 64 §16.7.7)', () => {
    it('sends what is owed, then ranks the player and their friends on today\'s card', async () => {
        const d = await render([answer([ASH, MISTY])], { latest: MINE });
        expect(d.calls).toEqual(['send', TODAY]);
        expect(d.loading).toBe('Loading the ranking…');
        expect(d.text('day')).toBe(`Daily Card ${TODAY}`);
        expect([...d.host.querySelectorAll('thead th')].map(th => th.textContent)).toEqual(['Rank', 'Player', 'Bouts won', 'Bouts', 'Poké', 'How it ended']);
        expect(d.table()).toEqual([
            ['1', 'Ash (you)', '5', 'W W L W W W', '4,700', 'Champion'],
            ['2', 'Misty', '1', 'W D L L', '25', 'Out of hearts'],
        ]);
        // The letters carry their words, and a row is headed by its player.
        expect(d.host.querySelector('tbody [role="img"]')!.getAttribute('aria-label')).toBe('won, won, lost, won, won, won');
        expect(d.host.querySelector('[data-board-you] th')!.getAttribute('scope')).toBe('row');
        expect([d.text('state'), d.text('standing')]).toEqual(['', '']);
        for (const id of ['own', 'names', 'retry', 'friends']) expect(d.byId(id), id).toBeNull();
        // Closing is the frame's X, so there is no footer to take the rows' room.
        expect(d.host.querySelector('.quiet-foot')).not.toBeNull();
        expect(d.host.querySelectorAll('[pmdDialogFooter] button')).toHaveLength(0);
    });

    it('puts another card under its own heading, after the player\'s', async () => {
        const d = await render([answer([BROCK, ASH, MISTY])], { latest: MINE });
        expect(d.table().map(cells => cells[1] ?? cells[0])).toEqual(['Ash (you)', 'Misty', 'Played a different card (AAAA)', 'Brock']);
        expect(d.table()[3]).toEqual(['1', 'Brock', '0', 'No bouts fought', '0', 'Cashed out']);
        expect(d.host.querySelector('th.other')!.getAttribute('scope')).toBe('rowgroup');
    });

    it('shows only who has played until the player\'s own run has ended, then the results', async () => {
        const d = await render([answer([MISTY, BROCK])]);
        expect(d.text('state')).toBe("Finish today's card to see how they did.");
        expect([...d.byId('names')!.querySelectorAll('li')].map(li => li.textContent)).toEqual(['Misty', 'Brock']);
        expect(d.byId('table')).toBeNull();
        // Nothing of how they did is in the page, the names' own words apart.
        expect(d.host.textContent).not.toMatch(/Out of hearts|Cashed out|AAAA/);
        d.dailyLatest.set(MINE);
        await d.settle();
        expect(d.byId('names')).toBeNull();
        expect(d.table()).toHaveLength(3);
    });

    it('switches to yesterday, which is open whatever today is, and back', async () => {
        const d = await render([answer([MISTY]), answer([MISTY]), answer([MISTY])]);
        const pressed = () => ['today', 'yesterday'].map(id => d.byId(id)!.getAttribute('aria-pressed'));
        expect(pressed()).toEqual(['true', 'false']);
        d.byId('yesterday')!.click();
        await d.settle();
        expect(pressed()).toEqual(['false', 'true']);
        expect(d.text('day')).toBe(`Daily Card ${YESTERDAY}`);
        expect(d.table()).toEqual([['2', 'Misty', '1', 'W D L L', '25', 'Out of hearts']]);
        d.byId('today')!.click();
        await d.settle();
        // The push is the opening's, not each switch's.
        expect(d.calls).toEqual(['send', TODAY, YESTERDAY, TODAY]);
    });

    it('with no friends yet: the player\'s own result, and a Friends button that reads the ranking again after', async () => {
        const d = await render([answer([ASH], 0), answer([ASH, MISTY], 1)], { latest: MINE });
        expect(d.text('state')).toBe('Add friends to see how they did on the same card.');
        expect(d.table()).toHaveLength(1);
        d.byId('friends')!.click();
        expect(d.openDialog).toHaveBeenCalledWith(FRIENDS_DIALOG);
        d.friendsClosed.next();
        await d.settle();
        expect(d.table()).toHaveLength(2);
        expect(d.byId('friends')).toBeNull();
    });

    it('says when no friend has played, and when nobody has', async () => {
        const alone = await render([answer([ASH])], { latest: MINE });
        expect(alone.text('state')).toBe('None of your friends has played this card yet.');
        expect(alone.table()).toHaveLength(1);
        TestBed.resetTestingModule();
        const nobody = await render([answer([]), answer([])]);
        expect(nobody.text('state')).toBe("Nobody has played today's card yet.");
        nobody.byId('yesterday')!.click();
        await nobody.settle();
        expect(nobody.text('state')).toBe("Nobody has a result on yesterday's card.");
    });

    it('tells a guest that it needs an account', async () => {
        const d = await render([{ kind: 'signed-out' }], { latest: { ...MINE, sent: undefined } });
        expect(d.text('state')).toBe('The ranking needs an account. Your result stays in this save.');
        expect(d.text('standing')).toBe('');
        expect(d.byId('retry')).toBeNull();
    });

    it('offers Try again when it cannot be read, which sends and reads again with focus on the day', async () => {
        const d = await render([{ kind: 'unavailable' }, answer([ASH, MISTY])], { latest: MINE });
        expect(d.text('state')).toBe('The ranking cannot be read right now.');
        d.byId('retry')!.click();
        expect(document.activeElement).toBe(d.byId('today'));
        await d.settle();
        expect(d.calls).toEqual(['send', TODAY, 'send', TODAY]);
        expect(d.table()).toHaveLength(2);
        expect(d.byId('retry')).toBeNull();
    });

    it.each([
        ['banned', 'This account is banned from online play, so your results are not on your friends\' ranking.'],
        ['frozen', 'This account is under review, so your results are not on your friends\' ranking until that is settled.'],
    ] as const)('an account %s reads the reason over the friends\' ranking, and its own result apart', async (hold, words) => {
        const d = await render([answer([MISTY])], { latest: { ...MINE, sent: undefined }, hold });
        expect(d.text('standing')).toBe(words);
        expect(d.text('own')).toBe('Your result: W W L W W W · Champion · 4,700 P');
        expect(d.table().map(cells => cells[1])).toEqual(['Misty']);
    });

    it('knows a ban from the online standing, with nothing left to send', async () => {
        const d = await render([answer([MISTY])], { latest: MINE, ban: true });
        expect(d.text('standing')).toBe(enText('story.colosseum.daily.standing.banned'));
    });

    it('says where a result that is not on it stands', async () => {
        const waiting = await render([answer([MISTY])], { latest: { ...MINE, sent: undefined } });
        expect(waiting.text('standing')).toBe("This result is waiting to be sent to your friends' ranking.");
        expect(waiting.text('own')).toContain('Champion');
        TestBed.resetTestingModule();
        const other = await render([answer([ASH, MISTY])], { latest: { ...MINE, sent: 'other' } });
        expect(other.text('standing')).toBe('Your first result today is the one your friends see.');
        expect(other.byId('own')).toBeNull();
        TestBed.resetTestingModule();
        const before = await render([answer([]), answer([ASH, MISTY])], { latest: { ...MINE, dayKey: YESTERDAY, sent: 'other' } });
        // Yesterday's result says nothing about today's card.
        expect(before.text('standing')).toBe('');
        before.byId('yesterday')!.click();
        await before.settle();
        expect(before.text('standing')).toBe('Your first result that day is the one your friends see.');
    });

    it('drops an answer to a day no longer on show', async () => {
        const d = await render([answer([MISTY])]);
        let late!: (value: DailyBoardAnswer) => void;
        d.board.mockImplementationOnce(() => new Promise(resolve => (late = resolve)));
        d.byId('yesterday')!.click();
        d.board.mockResolvedValueOnce(answer([], 0));
        d.byId('today')!.click();
        await d.settle();
        late(answer([MISTY]));
        await d.settle();
        expect(d.text('day')).toBe(`Daily Card ${TODAY}`);
        expect(d.byId('friends')).not.toBeNull();
    });

    it('is a server feature, so a build with no server opens its notice, under its own title', () => {
        expect(enText(onlineOnlyMark(ColosseumDailyBoardDialogComponent)!.titleKey)).toBe('Friends ranking');
    });
});

/**
 * The extremes (owner, 2026-12-25). What only a layout engine can show, at
 * 360x640, 390x844, 844x390 and 1280x720 in three languages and at both ends
 * of the text size, was measured in a browser (doc 64 §16.7.11).
 */
describe('ColosseumDailyBoardDialogComponent, at its limits', () => {
    const LONGEST = 'Thoughtful Masquerain #9999';
    /** The player and as many friends as the game allows; the player's row is number `at`. */
    const full = (at: number, code: (i: number) => string = () => 'C661') =>
        Array.from({ length: FRIEND_LIMITS.maxFriends + 1 }, (_, i) => row({ rank: i + 1, userId: i + 1, you: i === at, alias: LONGEST, code: code(i) }));

    /** A list `LIST` px tall of rows 50 px each, under headings of 40: what jsdom cannot lay out. */
    const LIST = 300;
    const ROW = 50;
    const HEAD = 40;
    function layOut(): void {
        const list = (el: Element) => el.classList.contains('body');
        const rect = (top: number, height: number) => ({ top, height, bottom: top + height, left: 0, right: 0, width: 0, x: 0, y: top, toJSON: () => ({}) }) as DOMRect;
        vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockImplementation(function (this: HTMLElement) { return list(this) ? LIST : 0; });
        vi.spyOn(Element.prototype, 'scrollHeight', 'get').mockImplementation(function (this: Element) { return list(this) ? HEAD + ROW * this.querySelectorAll('tbody tr').length : 0; });
        vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
            if (list(this)) return rect(100, LIST);
            if (this.tagName === 'THEAD') return rect(100, HEAD);
            const rows = [...document.querySelectorAll('tbody tr')];
            return rows.includes(this) ? rect(100 + HEAD + ROW * rows.indexOf(this) - document.querySelector('.body')!.scrollTop, ROW) : rect(0, 0);
        });
    }
    /** The player's row against the list: [below the headings, above the foot]. */
    const inView = (host: HTMLElement) => {
        const you = host.querySelector('[data-board-you]')!.getBoundingClientRect();
        return you.top >= 100 + HEAD && you.bottom <= 100 + LIST;
    };
    const list = (host: HTMLElement) => host.querySelector<HTMLElement>(`.body[${PMD_SCROLL_REGION_ATTR}]`)!;

    it('opens on the player\'s own row wherever it is, on one card or on a hundred, and on the top when that shows it', async () => {
        for (const [at, code] of [[60, () => 'C661'], [100, () => 'C661'], [60, (i: number) => i.toString(16).toUpperCase()]] as const) {
            layOut();
            const d = await render([answer(full(at, code), 100)], { latest: MINE });
            expect(d.host.querySelectorAll('[role="row"] > .player[scope="row"]')).toHaveLength(101);
            expect(inView(d.host), `row ${at}`).toBe(true);
            // On a card of their own the player is first, so there is nothing to scroll past.
            expect(list(d.host).scrollTop > 0).toBe(code(1) === code(2));
            vi.restoreAllMocks();
            TestBed.resetTestingModule();
            document.body.innerHTML = '';
        }
        layOut();
        const first = await render([answer(full(0), 100)], { latest: MINE });
        expect(list(first.host).scrollTop).toBe(0);
    });

    it('leaves the list where the player has scrolled it, until another day is opened', async () => {
        layOut();
        const d = await render([answer(full(60), 100), answer(full(60), 100)], { latest: MINE });
        list(d.host).scrollTop = 0;
        list(d.host).dispatchEvent(new Event('scroll'));
        d.dailyLatest.set({ ...MINE });
        await d.settle();
        expect(list(d.host).scrollTop).toBe(0);
        d.byId('yesterday')!.click();
        await d.settle();
        expect(inView(d.host)).toBe(true);
    });

    it('draws what the server has no business sending inside the same six cells', async () => {
        const d = await render([answer([
            row({ you: true, alias: 'W'.repeat(300), outcomes: Array(100).fill('W') as FriendBoardRow['outcomes'], paid: Number.MAX_SAFE_INTEGER }),
        ])], { latest: MINE });
        const [cells] = d.table();
        expect(cells).toHaveLength(6);
        // Letters apart, so the cell can wrap between any two.
        expect(cells![3]).toBe(Array(100).fill('W').join(' '));
        expect(cells![4]).toBe('9,007,199,254,740,991');
    });

    it('holds the table to its width whatever is in it, and gives each result a block of its own where six columns have no room', async () => {
        const scss = readFileSync(join(process.cwd(), 'src/app/features/colosseum/ui/dialog/colosseum-daily-board-dialog/colosseum-daily-board-table.scss'), 'utf8');
        expect(scss).toMatch(/table-layout: fixed;/);
        expect(scss).toMatch(/\.board th,\n\.board td \{[^}]*overflow-wrap: anywhere;/);
        expect(scss).toMatch(/@container ranking \(max-width: 30em\) \{\s*@include stacked;/);
        // `UI_DIALOG_FILL_QUERY`, where the frame scrolls the whole dialog as one.
        expect(scss).toContain(`@media ${UI_DIALOG_FILL_QUERY} {`);
        // A block says its numbers' headings, and the roles keep it a table when it is not drawn as one.
        const d = await render([answer([ASH, BROCK])], { latest: MINE });
        expect([...d.host.querySelectorAll('[data-board-you] [data-label]')].map(cell => cell.getAttribute('data-label'))).toEqual(['Bouts won', 'Poké']);
        const roles = (selector: string) => [...d.host.querySelectorAll(selector)].map(el => el.getAttribute('role'));
        expect(new Set(roles('table'))).toEqual(new Set(['table']));
        expect(new Set(roles('thead, tbody'))).toEqual(new Set(['rowgroup']));
        expect(new Set(roles('tr'))).toEqual(new Set(['row']));
        expect(new Set(roles('thead th'))).toEqual(new Set(['columnheader']));
        expect(new Set(roles('tbody th'))).toEqual(new Set(['rowheader']));
        expect(new Set(roles('td'))).toEqual(new Set(['cell']));
    });
});
