import { TestBed } from '@angular/core/testing';
import { DialogRef } from '@angular/cdk/dialog';
import { TranslationService } from '@singularity/ngx-utils';
import { onTestFinished, vi } from 'vitest';
import { gameDayKey, generateDailyBoard } from '@singularity/pmd-contracts';
import { BulletinBoardDialogComponent } from './bulletin-board-dialog.component';
import { SaveService } from '../../../../core/services/save/save.service';
import { SyncService } from '../../../../core/services/sync/sync.service';
import { DialogService } from '../../../../core/services/dialog/dialog.service';
import { ItemGrantService } from '../../../../core/services/grant/item-grant.service';
import { DatabaseService } from '../../../../core/services/database/database.service';
import { RescueService } from '../../../../core/services/rescue/rescue.service';
import { PmdAuthService } from '../../../../core/services/auth/pmd-auth.service';
import { StoryStateService } from '../../../../core/services/story/story-state.service';
import { ProgressService } from '../../../../core/services/progress/progress.service';

// The board closes itself over the EventBus to reopen the expedition review,
// and the bus extends Phaser's emitter — slow under jsdom and needing a
// canvas. The shared module mock is the repo's one answer
// (src/testing/phaser.mock).
vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);

/**
 * The board after the retro-list migration (doc 29 §7b).
 *
 * §7 filed this one as the hard migration — "5 tabs, variable-height cards,
 * async content" — so what is asserted here is the two things that make a
 * measured window possible at all: five tabs share ONE list, and a row is
 * one uniform shape with exactly one control on it, including the rows that
 * used to render an inert `<span>Accepted</span>` (a row that cannot take
 * focus breaks "cursor index n is row n").
 */

const PROFILE = {
    money: 0,
    rankPoints: 0,
    storyFlags: {} as Record<string, boolean>,
    story: { beats: {} as Record<string, boolean> },
};

describe('BulletinBoardDialogComponent', () => {
    let fixture: ReturnType<typeof TestBed.createComponent<BulletinBoardDialogComponent>>;
    /** What `SaveService.getMissions` answers; empty unless a test seeds it. */
    let missionDocs: unknown[];

    beforeEach(async () => {
        missionDocs = [];
        await TestBed.configureTestingModule({
            imports: [BulletinBoardDialogComponent],
            providers: [
                { provide: DialogRef, useValue: { close: vi.fn() } },
                { provide: TranslationService, useValue: { instant: (key: string) => key } },
                {
                    provide: SaveService,
                    useValue: {
                        getProfile: async () => PROFILE,
                        getMissions: async () => missionDocs,
                        setStoryFlag: async () => undefined,
                        acceptMission: async () => 'accepted',
                    },
                },
                { provide: SyncService, useValue: { markDirty: vi.fn() } },
                { provide: DialogService, useValue: { open: vi.fn() } },
                { provide: ItemGrantService, useValue: { grant: vi.fn(), drain: vi.fn() } },
                {
                    provide: DatabaseService,
                    useValue: {
                        listRunStates: async () => [],
                        getProgress: async () => ({
                            clearedIds: [],
                            highestUnlockedIndex: 1,
                        }),
                    },
                },
                {
                    provide: RescueService,
                    useValue: { listOpen: async () => [], listMine: async () => [] },
                },
                { provide: PmdAuthService, useValue: { isSignedIn: () => false } },
                {
                    provide: StoryStateService,
                    useValue: { hasBeat: async () => false, markBeat: async () => undefined },
                },
                {
                    provide: ProgressService,
                    useValue: { highestUnlockedIndex: () => 1, clearedIds: () => new Set() },
                },
            ],
        }).compileComponents();
    });

    async function render(): Promise<HTMLElement> {
        fixture = TestBed.createComponent(BulletinBoardDialogComponent);
        fixture.detectChanges();
        // The loads are untracked promises, which zoneless `whenStable()`
        // does not wait for — drain the macrotask queue instead.
        for (let i = 0; i < 3; i++) {
            await new Promise(resolve => setTimeout(resolve, 0));
            fixture.detectChanges();
        }
        return fixture.nativeElement as HTMLElement;
    }

    function clickTab(el: HTMLElement, label: string): void {
        [...el.querySelectorAll<HTMLButtonElement>('.tab')]
            .find(b => b.textContent!.trim() === label)!
            .click();
        fixture.detectChanges();
    }

    it('serves all five tabs from ONE cursor list with one rail', async () => {
        const el = await render();
        expect(el.querySelectorAll('.missions')).toHaveLength(1);
        expect(el.querySelectorAll('app-pmd-cursor-rail')).toHaveLength(1);

        const list = el.querySelector('.missions')!;
        for (const label of ['Story', 'Rescues', 'Accepted', 'Expeditions', 'Daily']) {
            clickTab(el, label);
            // The same node every time: a per-tab list would replace it, and
            // the viewChild the cursor hangs off would go with it.
            expect(el.querySelector('.missions')).toBe(list);
        }
    });

    it('windows the daily board and numbers rows against the whole board', async () => {
        const el = await render();
        const rows = el.querySelectorAll('.missions li');
        expect(rows.length).toBeGreaterThan(0);
        expect(rows[0].getAttribute('aria-posinset')).toBe('1');
        expect(Number(rows[0].getAttribute('aria-setsize'))).toBeGreaterThanOrEqual(rows.length);
    });

    it('is one tab stop, on the cursor row', async () => {
        const el = await render();
        const stops = el.querySelectorAll('.missions [tabindex="0"]');
        expect(stops).toHaveLength(1);
        expect(stops[0].getAttribute('aria-current')).toBe('true');
    });

    it('gives every row a control, so the cursor index stays the row index', async () => {
        const el = await render();
        for (const row of el.querySelectorAll('.missions li:not(.empty)')) {
            const button = row.querySelector('button');
            expect(button, 'a windowed row with nothing focusable in it').not.toBeNull();
            // aria-disabled, never [disabled]: a disabled control cannot take
            // focus and would put a hole in the cursor's walk.
            expect(button!.disabled).toBe(false);
        }
    });

    it('says why an empty tab is empty, inside the list', async () => {
        const el = await render();
        clickTab(el, 'Expeditions');
        const rows = el.querySelectorAll('.missions li');
        expect(rows).toHaveLength(1);
        expect(rows[0].classList.contains('empty')).toBe(true);
        expect(rows[0].textContent).toContain('No expeditions in progress');
    });

    /** Signed out, the rescue tab states the reason rather than losing the list. */
    it('keeps the list mounted when the rescue board needs a sign-in', async () => {
        const el = await render();
        clickTab(el, 'Rescues');
        expect(el.querySelectorAll('.missions')).toHaveLength(1);
        expect(el.querySelector('.missions li')!.textContent).toContain('Sign in');
    });

    /** …and the half that needs no account is still offered there (doc 16 tier 3). */
    it('offers rescue codes on the rescue tab signed out', async () => {
        const el = await render();
        clickTab(el, 'Rescues');
        const row = el.querySelector('.missions li')!;
        expect(row.textContent).toContain('Rescue codes');
        expect(row.querySelector('button')!.disabled).toBe(false);
    });

    it('replaces the scrollbar with a named rail', async () => {
        const el = await render();
        const rail = el.querySelector('app-pmd-cursor-rail')!;
        expect(rail.querySelector('.counter')!.textContent!.trim()).toContain('list_nav.page');
        const chevrons = rail.querySelectorAll('.chev');
        expect(chevrons).toHaveLength(2);
        for (const chev of chevrons) expect(chev.getAttribute('aria-label')).toBeTruthy();
    });

    /**
     * Owner, 2026-09-23: a claimed Mt. Thunder job still read "Accepted" on
     * the daily tab — it could not be run (claimed) nor abandoned (it was
     * not on the Accepted tab). The daily label comes from the doc's status.
     */
    it('labels a claimed posting "Claimed", never "Accepted", and keeps it off the Accepted tab', async () => {
        // Pinned inside the evening window where the UTC date (10-05) is
        // already a day ahead of the game day (10-04, rolls at 02:00
        // America/New_York): the board is the GAME day's, as the dialog's.
        vi.useFakeTimers({ toFake: ['Date'] });
        vi.setSystemTime(new Date('2026-10-05T01:30:00Z'));
        onTestFinished(() => {
            vi.useRealTimers();
        });
        const board = generateDailyBoard(gameDayKey(new Date()));
        const doc = (id: string, status: string) => ({
            id,
            boardDate: id.slice(6, 16),
            missionJson: board.find(m => m.id === id)!,
            status,
            progress: {},
            acceptedAt: '2026-09-23T08:00:00.000Z',
        });
        missionDocs = [doc(board[0].id, 'claimed'), doc(board[1].id, 'accepted')];

        const el = await render();
        const buttons = [...el.querySelectorAll('.missions li button')];
        expect(buttons[0].textContent!.trim()).toBe('Claimed');
        expect(buttons[0].getAttribute('aria-disabled')).toBe('true');
        expect(buttons[1].textContent!.trim()).toBe('Accepted');
        expect(buttons[2].textContent!.trim()).toBe('Accept');

        clickTab(el, 'Accepted');
        const rows = el.querySelectorAll('.missions li');
        expect(rows).toHaveLength(1);
        expect(rows[0].textContent).toContain('Abandon');
    });

    /**
     * The pinned notes are the one genuinely prose part of this dialog. They
     * must stay OUT of the list: a wrapped note among windowed rows is
     * exactly the variable-height row that makes one measured stride a lie.
     */
    it('keeps the pinned notes outside the windowed list', async () => {
        const el = await render();
        expect(el.querySelector('.notes')).not.toBeNull();
        expect(el.querySelector('.missions .post-notice')).toBeNull();
        expect(el.querySelector('.missions .wrongness-note')).toBeNull();
    });
});
