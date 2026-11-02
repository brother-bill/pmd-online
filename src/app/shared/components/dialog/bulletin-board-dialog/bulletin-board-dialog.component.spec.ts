import { TestBed } from '@angular/core/testing';
import { Subject, NEVER } from 'rxjs';
import { HubWorldScene } from '../../../../core/scenes/hub-world/hub-world.scene';
import { AppEvents, EventBus } from '../../../events';
import { BALANCE } from '../../../config/balance.config';
import { fakeDatabaseService } from '../../../../core/services/database/database.testing';
import type { RescueJob } from '../../../../core/services/rescue/rescue.service';
import { rescueJobToMission } from '../../../../core/services/rescue/rescue.service';
import { DialogRef } from '@angular/cdk/dialog';
import { TranslationService } from '@singularity/ngx-utils';
import { onTestFinished, vi } from 'vitest';
import { gameDayKey, generateDailyBoard } from '@singularity/pmd-contracts';
import { BulletinBoardDialogComponent } from './bulletin-board-dialog.component';
import { LibStackedSectionDirective } from '@singularity/ngx-ui';
import { By } from '@angular/platform-browser';
import { SaveService } from '../../../../core/services/save/save.service';
import { SyncService } from '../../../../core/services/sync/sync.service';
import { DialogService } from '../../../../core/services/dialog/dialog.service';
import { ItemGrantService } from '../../../../core/services/grant/item-grant.service';
import { DatabaseService } from '../../../../core/services/database/database.service';
import { RescueService } from '../../../../core/services/rescue/rescue.service';
import { PmdAuthService } from '../../../../core/services/auth/pmd-auth.service';
import { StoryStateService } from '../../../../core/services/story/story-state.service';
import { ProgressionService } from '../../../../core/services/progression/progression.service';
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
                        profileChanges: () => NEVER,
                        getProfile: async () => PROFILE,
                        getMissions: async () => missionDocs,
                        setStoryFlag: async () => undefined,
                        acceptMission: async () => 'accepted',
                    },
                },
                { provide: SyncService, useValue: { markDirty: vi.fn() } },
                {
                    provide: DialogService,
                    // The two reads the document keydown listeners make (the
                    // tab strip's `drives`, PageOwnerService's pane) when the
                    // keyboard spec below lets its keys bubble to the document.
                    useValue: { open: vi.fn(), drivesInput: () => false, inputPane: () => null },
                },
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

    /**
     * The floor under the two sections is the lib's, not a hand-built
     * `min-height` (guidelines/frontend/design-system.md, "Stacked scroll
     * regions use the library's floor"): the tab panel is the
     * `libStackedSections` stack, the notes and the jobs are its two named
     * `libStackedSection` regions, and the jobs' measured row is a `.mission`
     * inside the `<ul>` rather than the `<ul>` itself.
     */
    it('stacks the announcements and the jobs as two named lib sections', async () => {
        const el = await render();
        const panel = el.querySelector('.tab-panel')!;
        expect(panel.classList.contains('lib-stacked-sections')).toBe(true);

        const notes = el.querySelector('.notes')!;
        const pane = el.querySelector('.pane')!;
        for (const [section, label] of [[notes, 'Announcements'], [pane, 'Jobs']] as const) {
            expect(section.parentElement).toBe(panel);
            expect(section.classList.contains('lib-stacked-section')).toBe(true);
            expect(section.getAttribute('role')).toBe('region');
            expect(section.getAttribute('aria-label')).toBe(label);
            // A section that fits is not a tab stop (WCAG 2.4.3): jsdom lays
            // nothing out, so nothing overflows here.
            expect(section.hasAttribute('tabindex')).toBe(false);
        }
        expect(pane.querySelector('.missions')).not.toBeNull();
        expect(pane.querySelector('app-pmd-cursor-rail')).not.toBeNull();

        const jobs = fixture.debugElement.query(By.css('.pane')).injector.get(LibStackedSectionDirective);
        expect(jobs.rowSelector()).toBe('.mission');
        expect(fixture.debugElement.query(By.css('.notes')).injector.get(LibStackedSectionDirective).rowSelector()).toBeUndefined();

        // The other tabs have no announcements: the stack is the one jobs section.
        clickTab(el, 'Story');
        expect(el.querySelector('.notes')).toBeNull();
        expect(el.querySelectorAll('.tab-panel > .lib-stacked-section')).toHaveLength(1);
    });

    /**
     * The keyboard contract is the lib's: the section that overflows becomes
     * a tab stop, arrows scroll it as the browser's own scroll keys (the
     * directive handles none), and Escape is left alone on its way up to
     * the CDK dialog, which is what closes the board. jsdom has no layout,
     * so the overflow is pretended, the way the lib's own spec does it.
     */
    it('an overflowing section is a tab stop that swallows no key, so arrows scroll it and Escape still closes the dialog', async () => {
        const el = await render();
        const notes = el.querySelector<HTMLElement>('.notes')!;
        // The directive re-checks overflow after every render. A zoneless
        // tick with nothing dirty renders nothing, so the view is marked the
        // way a content change would mark it before each detectChanges.
        const rerender = () => {
            fixture.changeDetectorRef.markForCheck();
            fixture.detectChanges();
        };
        Object.defineProperty(notes, 'scrollHeight', { configurable: true, get: () => 300 });
        Object.defineProperty(notes, 'clientHeight', { configurable: true, get: () => 120 });
        rerender();
        expect(notes.getAttribute('tabindex')).toBe('0');

        notes.focus();
        expect(document.activeElement).toBe(notes);
        const reachedDialog: string[] = [];
        el.addEventListener('keydown', event => reachedDialog.push(event.key));
        for (const key of ['ArrowDown', 'ArrowUp', 'PageDown', 'Escape']) {
            const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true });
            notes.dispatchEvent(event);
            expect(event.defaultPrevented).toBe(false);
        }
        expect(reachedDialog).toEqual(['ArrowDown', 'ArrowUp', 'PageDown', 'Escape']);

        Object.defineProperty(notes, 'scrollHeight', { configurable: true, get: () => 120 });
        rerender();
        expect(notes.hasAttribute('tabindex')).toBe(false);
    });

    const rescueJob = (extra: Partial<RescueJob> = {}): RescueJob => ({
        id: 42, dungeonId: 'tiny-woods', dungeonIndex: 1, floor: 2, seed: '123',
        teamName: 'Public team', leaderSpecies: 'Pikachu', status: 'claimed',
        createdAt: '2026-10-14T00:00:00Z', ...extra,
    });
    function rescueProviders(jobs: RescueJob[], states: unknown[] = []) {
        TestBed.overrideProvider(ProgressionService, { useValue: { refresh: async () => ({ dungeons: new Set(['tiny-woods']) }) } });
        const cancel = vi.fn().mockResolvedValue(null);
        const complete = vi.fn().mockResolvedValue({ kind: 'unavailable' });
        const confirm = vi.fn().mockResolvedValue(true);
        const closed = new Subject<void>();
        TestBed.overrideProvider(DialogRef, { useValue: { close: vi.fn(), closed } });
        TestBed.overrideProvider(PmdAuthService, { useValue: { isSignedIn: () => true } });
        TestBed.overrideProvider(RescueService, { useValue: { listOpen: async () => [], listMine: async () => jobs, cancel, complete } });
        TestBed.overrideProvider(DialogService, { useValue: { confirm, open: vi.fn() } });
        TestBed.overrideProvider(TranslationService, { useValue: { instant: (key: string, params?: { name?: string; time?: string }) =>
            key === 'story.rescue.claimed-by' ? `Claimed by ${params?.name}` :
                key === 'story.rescue.time-left' ? `${params?.time} left` : key } });
        const clearRunState = vi.fn();
        TestBed.overrideProvider(DatabaseService, { useValue: { listRunStates: async () => states, clearRunState,
            getProgress: async () => ({ clearedIds: [], highestUnlockedIndex: 1 }) } });
        return { cancel, complete, confirm, closed, clearRunState };
    }

    it.each([
        [true, false, true], [false, true, false], [undefined, true, true], [undefined, false, false],
    ] as const)('uses postedByMe=%s with local SOS=%s for owner controls', async (postedByMe, local, own) => {
        rescueProviders([rescueJob({ postedByMe })], local ? [{ id: 'run', status: 'awaiting-rescue', rescueJobId: 42 }] : []);
        const el = await render();
        clickTab(el, 'Rescues');
        expect(el.textContent!.includes('story.rescue.my-sos')).toBe(own);
        expect([...el.querySelectorAll('button')].some(button => button.textContent?.trim() === 'story.rescue.withdraw')).toBe(own);
    });

    it('joins accepted jobs to private mine names and renders countdown outside live regions', async () => {
        vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'] });
        vi.setSystemTime(new Date('2026-10-14T12:00:00Z'));
        onTestFinished(() => { vi.useRealTimers(); });
        const h = rescueProviders([rescueJob({ postedByMe: false, claimedByName: 'Brave Badge', claimExpiresAt: '2026-10-14T12:01:00Z' })]);
        missionDocs = [{ id: 'player-rescue-42', status: 'accepted', missionJson: rescueJobToMission(rescueJob()), progress: {} }];
        const el = await render();
        clickTab(el, 'Accepted');
        expect(el.textContent).toContain('Claimed by Brave Badge');
        expect(el.textContent).toContain('0h 1m left');
        expect(el.querySelector('.mission-detail')!.closest('[role="status"], [aria-live]')).toBeNull();
        await vi.advanceTimersByTimeAsync(60_000);
        fixture.detectChanges();
        expect(el.textContent).toContain('story.rescue.revalidate');
        const now = (fixture.componentInstance as unknown as { now: { set(value: number): void } }).now;
        const writes = vi.spyOn(now, 'set');
        h.closed.next();
        fixture.detectChanges();
        await vi.advanceTimersByTimeAsync(60_000);
        expect(writes).not.toHaveBeenCalled();
        fixture.destroy();
    });

    it('uses a generic claim without deriving a name or a deadline', async () => {
        rescueProviders([rescueJob({ postedByMe: true, claimedAt: '2026-10-14T12:00:00Z' })]);
        const el = await render();
        clickTab(el, 'Rescues');
        expect(el.textContent).toContain('story.rescue.claimed');
        expect(el.textContent).toContain('story.rescue.time-unavailable');
        expect(el.textContent).not.toContain('Claimed by Public team');
    });

    it('awaits cancellation and leaves local frozen loot untouched on unavailable or refused cancellation', async () => {
        const state = { id: 'run', status: 'awaiting-rescue', rescueJobId: 42, dungeonId: 'tiny-woods', inventory: [{ itemKey: 'joy_seed', count: 4 }] };
        const h = rescueProviders([rescueJob({ postedByMe: true, claimedByName: 'Badge' })], [state]);
        const el = await render();
        clickTab(el, 'Rescues');
        const button = [...el.querySelectorAll<HTMLButtonElement>('button')].find(button => button.textContent?.trim() === 'story.rescue.withdraw')!;
        button.focus();
        button.click();
        await fixture.whenStable();
        expect(h.confirm).toHaveBeenCalledWith(expect.objectContaining({ defaultTo: 'cancel' }));
        expect(h.cancel).toHaveBeenCalledWith(42);
        expect(h.clearRunState).not.toHaveBeenCalled();
        expect(state.inventory).toEqual([{ itemKey: 'joy_seed', count: 4 }]);
        h.cancel.mockResolvedValue(rescueJob({ status: 'claimed' }));
        button.click();
        await fixture.whenStable();
        expect(h.clearRunState).not.toHaveBeenCalled();
    });

    it('refreshes authoritative ownership after cross-device cancellation rather than replacing it with the cancel DTO', async () => {
        const jobs = [rescueJob({ postedByMe: true })];
        const h = rescueProviders(jobs);
        h.cancel.mockImplementation(async () => {
            jobs[0] = rescueJob({ postedByMe: true, status: 'cancelled' });
            return rescueJob({ status: 'cancelled' });
        });
        const el = await render();
        clickTab(el, 'Rescues');
        [...el.querySelectorAll<HTMLButtonElement>('button')].find(button => button.textContent?.trim() === 'story.rescue.withdraw')!.click();
        await fixture.whenStable();
        fixture.detectChanges();
        expect(el.textContent).toContain('story.rescue.status-cancelled');
        expect(el.textContent).toContain('story.rescue.my-sos');
        expect(h.clearRunState).not.toHaveBeenCalled();
    });

    it('routes withdrawn frozen loot through one real durable Hub review despite concurrent callers', async () => {
        const jobs = [rescueJob({ postedByMe: true })];
        const state = { id: 'tiny-woods', runSeed: 42, updatedAt: 'frozen', status: 'awaiting-rescue',
            rescueJobId: 42, dungeonId: 'tiny-woods', inventory: [{ itemKey: 'oran_berry', count: 4 }], rescueRewardItem: 'joy_seed' };
        const h = rescueProviders(jobs, [state]);
        const financial = fakeDatabaseService({ profile: [{ ...PROFILE, id: 'main', money: 200, storyFlags: {} }], runStates: [state] });
        TestBed.overrideProvider(DatabaseService, { useValue: financial.service });
        TestBed.overrideProvider(SaveService, { useFactory: () => new SaveService() });
        const save = TestBed.inject(SaveService);
        vi.spyOn(save, 'getStorageCaps').mockResolvedValue({ kangaskhan: 64, home: 64 });
        let releaseMoney!: () => void;
        let releaseStorage!: () => void;
        const moneyGate = new Promise<void>(resolve => { releaseMoney = resolve; });
        const storageGate = new Promise<void>(resolve => { releaseStorage = resolve; });
        const mutate = save.mutateProfile.bind(save);
        let profileWrites = 0;
        const mutateProfile = vi.spyOn(save, 'mutateProfile').mockImplementation(async change => {
            if (++profileWrites === 1) await moneyGate;
            return mutate(change);
        });
        const database: DatabaseService = financial.service;
        const write = database.withSaveMutation.bind(database);
        let mutations = 0;
        vi.spyOn(database, 'withSaveMutation').mockImplementation((generation, active, mutation) =>
            write(generation, active, async owned => {
                if (++mutations === 3) await storageGate;
                return mutation(owned);
            }));
        const cleared = vi.spyOn(database, 'clearFrozenCollapse');
        h.cancel.mockImplementation(async () => { jobs[0] = rescueJob({ status: 'cancelled', postedByMe: true }); return jobs[0]; });
        const el = await render();
        const hub = Object.assign(Object.create(HubWorldScene.prototype), {
            hubVisitId: 1, auth: TestBed.inject(PmdAuthService), scene: { isActive: () => true },
            run: { isActive: () => false }, awaitRejoinFollow: async () => {}, db: financial.service, save,
            rescue: TestBed.inject(RescueService), dialogService: { confirm: async () => true },
        }) as HubWorldScene;
        const review = () => HubWorldScene.prototype['resolveFrozenRun'].call(hub);
        const eventReviews: Promise<void>[] = [];
        const emit = vi.spyOn(EventBus, 'emit').mockImplementation(event => {
            if (event === AppEvents.OPEN_EXPEDITION_REVIEW) eventReviews.push(review());
            return true;
        });
        clickTab(el, 'Rescues');
        const withdrawing = fixture.componentInstance['withdrawSos'](jobs[0]);
        await new Promise(resolve => setTimeout(resolve, 0));
        const concurrent = review();
        await new Promise(resolve => setTimeout(resolve, 0));
        try {
            expect(mutateProfile).toHaveBeenCalledTimes(1);
            expect(cleared).not.toHaveBeenCalled();
            expect(emit).toHaveBeenCalledWith(AppEvents.OPEN_EXPEDITION_REVIEW, {});
            releaseMoney(); await new Promise(resolve => setTimeout(resolve, 0));
            expect((await save.getStorage()).reduce((sum, row) => sum + row.qty, 0)).toBe(0);
            expect(cleared).not.toHaveBeenCalled();
        } finally {
            releaseMoney(); releaseStorage();
            await Promise.all([withdrawing, concurrent, ...eventReviews]); emit.mockRestore();
        }
        expect((await save.getProfile()).money).toBe(200 * (1 - BALANCE.collapseMoneyLossPct));
        expect(Object.fromEntries((await save.getStorage()).map(row => [row.itemId, row.qty + row.lockedQty])))
            .toEqual({ oran_berry: 2, joy_seed: 1 });
        expect(cleared).toHaveBeenCalledTimes(1);
    });

    it.each(['closed', 'account'] as const)('does not dispatch late withdrawal settlement after %s replacement', async change => {
        const jobs = [rescueJob({ postedByMe: true })];
        const states = [{ id: 'run', status: 'awaiting-rescue', rescueJobId: 42 }];
        const h = rescueProviders(jobs, states);
        let release!: (job: RescueJob) => void;
        h.cancel.mockImplementation(() => new Promise<RescueJob>(resolve => { release = resolve; }));
        let account = 1;
        TestBed.overrideProvider(PmdAuthService, { useValue: { isSignedIn: () => true, get accountVersion() { return account; } } });
        await render();
        const emit = vi.spyOn(EventBus, 'emit');
        try {
            const withdrawal = fixture.componentInstance['withdrawSos'](jobs[0]);
            await new Promise(resolve => setTimeout(resolve, 0));
            if (change === 'closed') h.closed.next();
            else account++;
            release(rescueJob({ status: 'cancelled' }));
            await withdrawal;
            expect(emit).not.toHaveBeenCalledWith(AppEvents.OPEN_EXPEDITION_REVIEW, {});
            expect(h.clearRunState).not.toHaveBeenCalled();
            expect(states).toHaveLength(1);
        } finally { emit.mockRestore(); }
    });

    it.each(['rescue-withdrawn', 'claim-expired'])('revalidates an old eager completed rescue before any reward writes: %s', async code => {
        const h = rescueProviders([]);
        h.complete.mockResolvedValue({ kind: 'refused', code });
        const abandonMission = vi.fn();
        const setMissionStatus = vi.fn();
        TestBed.overrideProvider(SaveService, { useValue: { getProfile: async () => PROFILE, profileChanges: () => NEVER, getMissions: async () => missionDocs,
            abandonMission, setMissionStatus } });
        missionDocs = [{ id: 'player-rescue-42', status: 'completed', missionJson: rescueJobToMission(rescueJob({ rewardItemId: 'joy_seed' })), progress: {} }];
        const el = await render();
        clickTab(el, 'Accepted');
        el.querySelector<HTMLButtonElement>('.missions button')!.click();
        await fixture.whenStable();
        expect(h.complete).toHaveBeenCalledWith(42);
        expect(abandonMission).toHaveBeenCalledWith('player-rescue-42');
        expect(TestBed.inject(ItemGrantService).grant).not.toHaveBeenCalled();
        expect(setMissionStatus).not.toHaveBeenCalled();
    });

});
