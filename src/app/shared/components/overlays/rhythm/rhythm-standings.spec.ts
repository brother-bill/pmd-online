import { computed, signal } from '@angular/core';
import type { ComponentFixture } from '@angular/core/testing';
import { TestBed } from '@angular/core/testing';
import { LibGamepadService, LibSoundFxService } from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';
import { Subject } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { DialogService } from '../../../../core/services/dialog/dialog.service';
import { InputDeviceService } from '../../../../core/services/input/input-device.service';
import type {
    RhythmActiveRun,
    RhythmParticipantRow,
} from '../../../../core/services/rhythm/rhythm-session.service';
import {
    RhythmService,
    type RhythmPhase,
    type RhythmSyncStatus,
} from '../../../../core/services/rhythm/rhythm.service';
import type { RhythmSnapshot } from '../../../lib/minigames/rhythm/rhythm-machine';
import type { RhythmResult } from '../../../lib/minigames/rhythm/rhythm-scoring';
import { RhythmOverlayComponent } from './rhythm-overlay.component';
import {
    ownPlacing,
    placedKey,
    rankStandings,
    standingState,
    standingsSettled,
} from './rhythm-standings.component';

/**
 * The Stadium results' standings (doc 26 §10.6): everybody's final place in
 * a shared run, live until their final rows arrive, and our placing said once.
 *
 * The run and the session are fake signals, as in `rhythm-party.spec.ts` —
 * the overlay only presents them. The translation stub returns the key with
 * its params, so an assertion names the line rather than an English sentence.
 */

const RUN: RhythmActiveRun = {
    runId: 'run-1',
    chartId: 'stadium-rave',
    durationMs: 60_000,
    coordinatorId: 'peer-a',
    generation: 0,
    role: 'participant',
    joinPositionMs: 0,
    ended: false,
};

const RESULT: RhythmResult = {
    chartId: 'stadium-rave',
    tally: { perfect: 8, great: 2, good: 1, miss: 1, stray: 0, skipped: 0 },
    score: 1234,
    maxCombo: 10,
    accuracy: 0.86,
    grade: 'a',
    fullCombo: false,
    money: 120,
    noteCount: 12,
};

const SNAPSHOT: RhythmSnapshot = {
    score: 1234,
    combo: 0,
    maxCombo: 10,
    tally: RESULT.tally,
    last: null,
    judged: 7,
    accountable: 12,
};

function row(peerId: string, over: Partial<RhythmParticipantRow> = {}): RhythmParticipantRow {
    return {
        peerId,
        self: false,
        name: `Name-${peerId}`,
        status: 'finished',
        score: 0,
        combo: 0,
        maxCombo: 0,
        judged: 12,
        accountable: 12,
        joinPositionMs: 0,
        ...over,
    };
}

const SELF = (over: Partial<RhythmParticipantRow> = {}) =>
    row('self-id', { self: true, name: null, score: 1234, maxCombo: 10, ...over });

function fakeRhythm() {
    const phase = signal<RhythmPhase>('idle');
    const result = signal<RhythmResult | null>(null);
    const syncStatus = signal<RhythmSyncStatus>({ kind: 'off' });
    return {
        phase,
        result,
        syncStatus,
        close: vi.fn(() => phase.set('idle')),
        activeRun: signal<RhythmActiveRun | null>(null),
        resultRunId: signal<string | null>(null),
        participants: signal<readonly RhythmParticipantRow[]>([]),
        floorCompany: vi.fn(() => 0),
        peerHits: signal(new Map()),
        isPartyMate: () => true,
        nudge: () => null,
        padNudge: () => null,
        sendNudge: () => false,
        nudgeWaitMs: () => 0,
        lobby: signal(null),
        roomRun: signal(null),
        chartId: signal('stadium-rave'),
        chart: signal(null),
        notes: signal([]),
        songMs: signal(0),
        /** In a stub the drawn clock is the clock (`RhythmService.drawMs`). */
        get drawMs() {
            return this.songMs;
        },
        snapshot: signal<RhythmSnapshot | null>(null),
        message: signal(''),
        retryAudio: vi.fn(),
        active: computed(() => phase() !== 'idle'),
        running: computed(() => phase() === 'leadIn' || phase() === 'playing'),
        start: vi.fn(async () => undefined),
        openLobby: vi.fn(async () => undefined),
        quit: vi.fn(async () => undefined),
        press: vi.fn(),
    };
}

describe('the Stadium results standings', () => {
    let rhythm = fakeRhythm();
    let fixture: ComponentFixture<RhythmOverlayComponent>;

    function render(): void {
        fixture.detectChanges();
        fixture.detectChanges();
    }

    const $ = <T extends Element = HTMLElement>(selector: string): T | null =>
        (fixture.nativeElement as HTMLElement).querySelector<T>(selector);
    const $$ = <T extends Element = HTMLElement>(selector: string): T[] =>
        Array.from((fixture.nativeElement as HTMLElement).querySelectorAll<T>(selector));
    const live = (): string => $('.rhythm > [role="status"]')!.textContent!.trim();
    const names = (): string[] =>
        $$('.standings tbody th[scope="row"]').map(el => el.firstChild!.textContent!.trim());

    /** A shared run's results, with these rows on the session. */
    function results(rows: RhythmParticipantRow[], run: RhythmActiveRun = RUN): void {
        rhythm.activeRun.set(run);
        rhythm.participants.set(rows);
        rhythm.syncStatus.set({ kind: 'synced', role: 'participant', driftMs: 0 });
        rhythm.phase.set('playing');
        render();
        rhythm.snapshot.set(SNAPSHOT);
        rhythm.resultRunId.set(run.runId);
        rhythm.result.set(RESULT);
        rhythm.phase.set('results');
        render();
    }

    beforeEach(() => {
        rhythm = fakeRhythm();
        TestBed.configureTestingModule({
            providers: [
                { provide: RhythmService, useValue: rhythm as unknown as RhythmService },
                {
                    provide: InputDeviceService,
                    useValue: { choose: (keyboard: string) => keyboard, device: () => 'keyboard' },
                },
                {
                    provide: TranslationService,
                    useValue: {
                        instant: (key: string, params?: Record<string, unknown>) =>
                            params ? `${key}${JSON.stringify(params)}` : key,
                    },
                },
                {
                    provide: LibGamepadService,
                    useValue: {
                        registerAction: () => undefined,
                        unregisterAction: () => undefined,
                        buttonEvents: () => new Subject().asObservable(),
                    },
                },
                { provide: LibSoundFxService, useValue: { play: () => undefined } },
            ],
        });
        TestBed.inject(DialogService);
        fixture = TestBed.createComponent(RhythmOverlayComponent);
        render();
    });

    afterEach(() => {
        fixture.destroy();
        TestBed.resetTestingModule();
    });

    it('is a real table: a caption, column headers, a row header per dancer', () => {
        results([SELF(), row('peer-a', { name: 'Azurill', score: 900 })]);

        const table = $('.panel.results table.standings')!;
        expect(table.querySelector('caption')!.textContent!.trim()).toBe('story.rhythm.standings.title');
        expect($$('.standings thead th[scope="col"]').map(th => th.textContent!.trim())).toEqual([
            'story.rhythm.standings.col.rank',
            'story.rhythm.standings.col.name',
            'story.rhythm.standings.col.score',
            'story.rhythm.standings.col.notes',
            'story.rhythm.standings.col.combo',
            'story.rhythm.standings.col.status',
        ]);
        expect($$('.standings tbody tr')).toHaveLength(2);
        // Not a live region: the placing is the overlay's one line, below.
        expect(table.closest('[aria-live]')).toBeNull();
        expect($('app-rhythm-standings .reported')!.textContent!.trim()).toBe(
            'story.rhythm.standings.selfReported',
        );
    });

    it('ranks by score with ties sharing a place, and marks our row "You"', () => {
        results([
            SELF({ score: 500, maxCombo: 7, judged: 12, accountable: 12 }),
            row('peer-a', { name: 'Azurill', score: 900, maxCombo: 30 }),
            row('peer-b', { name: 'Bulbasaur', score: 500, judged: 6, accountable: 8, joinPositionMs: 32_400 }),
        ]);

        expect(names()).toEqual(['Azurill', 'Bulbasaur', 'story.rhythm.party.you']);
        const [first, second, third] = $$('.standings tbody tr');
        expect(first.querySelector('td')!.textContent!.trim()).toBe('1');
        // 500 and 500 share second; the peer id breaks the tie for the order.
        expect(second.querySelector('td')!.textContent!.trim()).toBe('2');
        expect(third.querySelector('td')!.textContent!.trim()).toBe('2');

        const self = $('.standings tr.self')!;
        expect($$('.standings tr.self')).toHaveLength(1);
        expect(self.querySelector('th')!.textContent!.trim()).toBe('story.rhythm.party.you');
        const cells = Array.from(self.querySelectorAll('td')).map(td => td.textContent!.trim());
        expect(cells).toEqual(['2', '500', '12/12', '7', 'story.rhythm.party.status.finished']);

        // A late joiner says where they came in, under their name.
        const late = $$('.standings tbody tr').find(tr => tr.textContent!.includes('Bulbasaur'))!;
        expect(late.querySelector('.came-in')!.textContent!.trim()).toBe(
            'story.rhythm.standings.cameIn{"time":"0:32"}',
        );
        expect(Array.from(late.querySelectorAll('td')).map(td => td.textContent!.trim())[2]).toBe('6/8');
    });

    it('updates live while somebody is still dancing, and never takes focus off Again', () => {
        results([SELF({ score: 500 }), row('peer-a', { name: 'Azurill', status: 'playing', score: 100 })]);
        const again = document.activeElement;
        expect(again!.textContent!.trim()).toBe('story.rhythm.ui.again');
        expect(names()).toEqual(['story.rhythm.party.you', 'Azurill']);
        expect($('.standings tr[data-state="dancing"] .state')!.textContent!.trim()).toBe(
            'story.rhythm.standings.dancing',
        );

        rhythm.participants.set([SELF({ score: 500 }), row('peer-a', { name: 'Azurill', status: 'playing', score: 800 })]);
        render();
        expect(names()).toEqual(['Azurill', 'story.rhythm.party.you']);
        expect(document.activeElement).toBe(again);
    });

    it('says the final placing once, when the last dancer is in — never for a score', () => {
        results([SELF({ score: 500 }), row('peer-a', { status: 'playing', score: 100 }), row('peer-b', { score: 900 })]);
        expect(live()).toMatch(/^story\.rhythm\.ui\.summary/);
        expect(live()).not.toContain('placed');

        rhythm.participants.set([SELF({ score: 500 }), row('peer-a', { status: 'playing', score: 700 }), row('peer-b', { score: 900 })]);
        render();
        expect(live()).not.toContain('placed');

        rhythm.participants.set([SELF({ score: 500 }), row('peer-a', { status: 'finished', score: 700 }), row('peer-b', { score: 900 })]);
        render();
        expect(live()).toBe('story.rhythm.standings.placed.few{"rank":3,"count":3}');

        // Anything after that (a name arriving, a re-render) does not say it again.
        rhythm.participants.set([SELF({ score: 500 }), row('peer-a', { status: 'finished', score: 700, name: 'Late name' }), row('peer-b', { score: 900 })]);
        render();
        expect(live()).toBe('story.rhythm.standings.placed.few{"rank":3,"count":3}');
    });

    it('says it with the summary when everybody was already done', () => {
        results([SELF({ score: 900 }), row('peer-a', { status: 'left', score: 100 })]);
        expect(live()).toMatch(/^story\.rhythm\.ui\.summary.* story\.rhythm\.standings\.placed\.one\{"rank":1,"count":2\}$/);
    });

    it('rebuilds our own row when we walked out (the session no longer has one)', () => {
        results([row('peer-a', { status: 'playing', score: 100 })], { ...RUN, role: 'left', joinPositionMs: 12_000 });

        const self = $('.standings tr.self')!;
        expect(self.dataset['state']).toBe('left');
        const cells = Array.from(self.querySelectorAll('td')).map(td => td.textContent!.trim());
        expect(cells).toEqual(['1', '1234', '7/12', '10', 'story.rhythm.party.status.left']);
        expect(self.querySelector('.came-in')!.textContent).toContain('"time":"0:12"');
    });

    it('is drawn for a shared run with company only', () => {
        // Nobody else's row: no table.
        results([SELF()]);
        expect($('app-rhythm-standings')).toBeNull();

        // A solo result over a previous run's rows (the session keeps them).
        rhythm.close();
        render();
        rhythm.activeRun.set({ ...RUN, role: 'left' });
        rhythm.participants.set([row('peer-a', { score: 100 })]);
        rhythm.resultRunId.set(null);
        rhythm.result.set(RESULT);
        rhythm.phase.set('results');
        render();
        expect($('.panel.results')).not.toBeNull();
        expect($('app-rhythm-standings')).toBeNull();

        // A result from another run than the rows on hand.
        rhythm.resultRunId.set('run-0');
        render();
        expect($('app-rhythm-standings')).toBeNull();
    });
});

describe('standings helpers', () => {
    it('ranks best first, ties share a place, the peer id orders a tie', () => {
        const ranked = rankStandings([
            row('c', { score: 10 }),
            row('b', { score: 50 }),
            row('a', { score: 50 }),
            row('d', { score: 0 }),
        ]);
        expect(ranked.map(s => [s.row.peerId, s.rank])).toEqual([
            ['a', 1],
            ['b', 1],
            ['c', 3],
            ['d', 4],
        ]);
    });

    it('is settled once no row is ready or playing', () => {
        expect(standingState('ready')).toBe('dancing');
        expect(standingState('playing')).toBe('dancing');
        expect(standingState('failed')).toBe('failed');
        expect(standingsSettled([row('a'), row('b', { status: 'left' }), row('c', { status: 'failed' })])).toBe(true);
        expect(standingsSettled([row('a'), row('b', { status: 'ready' })])).toBe(false);
    });

    it('places us only when final and against somebody', () => {
        expect(ownPlacing([SELF()])).toBeNull();
        expect(ownPlacing([SELF(), row('a', { status: 'playing' })])).toBeNull();
        expect(ownPlacing([SELF({ score: 5 }), row('a', { score: 9 }), row('b', { score: 1 })])).toEqual({
            rank: 2,
            of: 3,
        });
    });

    it('picks the English ordinal suffix key', () => {
        expect([1, 2, 3, 4, 11, 12, 13, 21, 22, 23, 101].map(placedKey)).toEqual([
            'story.rhythm.standings.placed.one',
            'story.rhythm.standings.placed.two',
            'story.rhythm.standings.placed.few',
            'story.rhythm.standings.placed.other',
            'story.rhythm.standings.placed.other',
            'story.rhythm.standings.placed.other',
            'story.rhythm.standings.placed.other',
            'story.rhythm.standings.placed.one',
            'story.rhythm.standings.placed.two',
            'story.rhythm.standings.placed.few',
            'story.rhythm.standings.placed.one',
        ]);
    });
});
