import type { ComponentFixture } from '@angular/core/testing';
import { TestBed } from '@angular/core/testing';
import { TranslationService } from '@singularity/ngx-utils';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import type { RhythmParticipantRow } from '../../../../core/services/rhythm/rhythm-session.service';
import { BALANCE } from '../../../config/balance.config';
import { LANE_GLYPH, RHYTHM_LANES, type RhythmLane } from '../../../config/rhythm.config';
import type { BeatmapNote } from '../../../lib/minigames/rhythm/beatmap';
import type { RhythmJudgement } from '../../../lib/minigames/rhythm/rhythm-scoring';
import type { RhythmHit } from '../../../lib/minigames/rhythm/rhythm-sync';
import { RhythmPeerLanesComponent, peerLanePips, pickPeerLanes } from './rhythm-peer-lanes.component';

/**
 * The other dancers' preview lanes (doc 26 §10.6). The picking and the pip
 * placement are pure and tested as such; the component is mounted for what
 * only the DOM can say — one strip per dancer, a shape per judgement, and
 * nothing a screen reader is handed.
 *
 * jsdom has no layout, but it does cascade the component's declared styles
 * into `getComputedStyle`, which is what the shape assertions read.
 */

const WINDOW = BALANCE.stadiumSync.peerLaneWindowMs;

function row(peerId: string, over: Partial<RhythmParticipantRow> = {}): RhythmParticipantRow {
    return {
        peerId,
        self: false,
        name: `Name-${peerId}`,
        status: 'playing',
        score: 0,
        combo: 0,
        maxCombo: 0,
        judged: 0,
        accountable: 0,
        joinPositionMs: 0,
        ...over,
    };
}

const SELF = row('self-id', { self: true, name: null });

/** One note a second from 1 s, round the four lanes: note i is at (i + 1) s in lane i % 4. */
const NOTES: BeatmapNote[] = Array.from({ length: 40 }, (_, i) => ({
    timeMs: (i + 1) * 1_000,
    lane: RHYTHM_LANES[i % 4]!,
    strength: 1,
}));

const everyone = () => true;
const ids = (rows: readonly RhythmParticipantRow[]) => rows.map(r => r.peerId);
const pipsIn = (columns: ReturnType<typeof peerLanePips>, lane: RhythmLane) =>
    columns.find(column => column.lane === lane)!.pips;

describe('pickPeerLanes', () => {
    it('never gives us a lane of our own', () => {
        expect(ids(pickPeerLanes([SELF, row('a')], everyone))).toEqual(['a']);
        expect(pickPeerLanes([SELF], everyone)).toEqual([]);
    });

    it(`shows at most ${BALANCE.stadiumSync.peerLanesShown} dancers — the board still lists everybody`, () => {
        expect(BALANCE.stadiumSync.peerLanesShown).toBe(3);
        const rows = [SELF, row('a'), row('b'), row('c'), row('d'), row('e')];
        expect(ids(pickPeerLanes(rows, everyone))).toEqual(['a', 'b', 'c']);
        expect(ids(pickPeerLanes(rows, everyone, 1))).toEqual(['a']);
    });

    it('puts party mates first, then join order: where they came in, then when we heard them', () => {
        const rows = [
            SELF,
            row('gone-early', { joinPositionMs: 0 }),
            row('late', { joinPositionMs: 20_000 }),
            row('second', { joinPositionMs: 0 }),
            row('top', { joinPositionMs: 0 }),
        ];
        const mate = (peerId: string) => peerId !== 'gone-early';
        // Peer ids are deliberately out of alphabetical order: join order is
        // the session's own order, not the id's.
        expect(ids(pickPeerLanes(rows, mate, 8))).toEqual(['second', 'top', 'late', 'gone-early']);
        // Bounded AFTER ordering: the one who left the party is the one dropped.
        expect(ids(pickPeerLanes(rows, mate))).toEqual(['second', 'top', 'late']);
    });

    it('never reorders on a score', () => {
        const rows = [SELF, row('a', { score: 10 }), row('b', { score: 9_000, combo: 40 })];
        expect(ids(pickPeerLanes(rows, everyone))).toEqual(['a', 'b']);
    });
});

describe('peerLanePips', () => {
    it("places a pip at the NOTE's chart time on our clock, not when it arrived", () => {
        // Note 9 (10 s, lane 'down') arrives late; our clock reads 10.6 s.
        const columns = peerLanePips([{ note: 9, judgement: 'great' }], NOTES, 10_600, false);
        expect(pipsIn(columns, 'down')).toEqual([{ note: 9, judgement: 'great', at: (600 / WINDOW) * 100 }]);
        for (const lane of ['left', 'up', 'right'] as const) expect(pipsIn(columns, lane)).toEqual([]);
    });

    it('slides: the same pip moves down the lane as our clock runs', () => {
        const hits: RhythmHit[] = [{ note: 9, judgement: 'good' }];
        const at = (songMs: number) => pipsIn(peerLanePips(hits, NOTES, songMs, false), 'down')[0]?.at;
        expect(at(10_000)).toBe(0);
        expect(at(10_000 + WINDOW / 2)).toBeCloseTo(50, 6);
        expect(at(10_000 + WINDOW)).toBeCloseTo(100, 6);
        // Past the window it is gone.
        expect(at(10_001 + WINDOW)).toBeUndefined();
    });

    it('keeps the window [now − 3 s, now]: older pips drop, a note our clock has not reached sits on the now edge', () => {
        const hits: RhythmHit[] = [
            { note: 0, judgement: 'perfect' }, // 1 s — long gone
            { note: 4, judgement: 'perfect' }, // 5 s — 3.5 s ago
            { note: 6, judgement: 'miss' }, // 7 s — 1.5 s ago
            { note: 8, judgement: 'great' }, // 9 s — a peer a hair ahead of us
        ];
        const columns = peerLanePips(hits, NOTES, 8_500, false);
        const all = columns.flatMap(column => column.pips);
        expect(all.map(pip => pip.note).sort()).toEqual([6, 8]);
        expect(pipsIn(columns, 'up')).toEqual([{ note: 6, judgement: 'miss', at: 50 }]);
        expect(pipsIn(columns, 'left')).toEqual([{ note: 8, judgement: 'great', at: 0 }]);
    });

    it('ignores a note index the chart does not have, and a hit reported twice', () => {
        const columns = peerLanePips(
            [
                { note: 999, judgement: 'perfect' },
                { note: 9, judgement: 'good' },
                { note: 9, judgement: 'good' },
            ],
            NOTES,
            10_000,
            false,
        );
        expect(columns.flatMap(column => column.pips)).toHaveLength(1);
    });

    it('always gives the four lanes in highway order, each with its LANE_GLYPH', () => {
        const columns = peerLanePips([], NOTES, 0, false);
        expect(columns.map(column => column.lane)).toEqual([...RHYTHM_LANES]);
        expect(columns.map(column => column.glyph)).toEqual(RHYTHM_LANES.map(lane => LANE_GLYPH[lane]));
    });

    describe('under reduced motion', () => {
        const hits: RhythmHit[] = [
            { note: 1, judgement: 'perfect' }, // 2 s, down
            { note: 5, judgement: 'good' }, // 6 s, down
            { note: 6, judgement: 'miss' }, // 7 s, up
        ];

        it('shows each lane its latest hit only, on the now edge', () => {
            const columns = peerLanePips(hits, NOTES, 7_500, true);
            expect(pipsIn(columns, 'down')).toEqual([{ note: 5, judgement: 'good', at: 0 }]);
            expect(pipsIn(columns, 'up')).toEqual([{ note: 6, judgement: 'miss', at: 0 }]);
        });

        it('does not slide: the pip stays put until it ages out', () => {
            const at = (songMs: number) => peerLanePips(hits, NOTES, songMs, true)[1]!.pips.map(pip => pip.at);
            expect(at(6_000)).toEqual([0]);
            expect(at(7_000)).toEqual([0]);
            expect(at(6_000 + WINDOW)).toEqual([0]);
            expect(at(6_001 + WINDOW)).toEqual([]);
        });
    });
});

describe('RhythmPeerLanesComponent', () => {
    let fixture: ComponentFixture<RhythmPeerLanesComponent>;

    beforeEach(() => {
        TestBed.configureTestingModule({
            providers: [
                {
                    provide: TranslationService,
                    useValue: {
                        instant: (key: string, params?: Record<string, unknown>) =>
                            params ? `${key}${JSON.stringify(params)}` : key,
                    },
                },
            ],
        });
        fixture = TestBed.createComponent(RhythmPeerLanesComponent);
    });

    afterEach(() => {
        fixture.destroy();
        TestBed.resetTestingModule();
    });

    function render(
        rows: readonly RhythmParticipantRow[],
        hits: ReadonlyMap<string, readonly RhythmHit[]> = new Map(),
        songMs = 10_000,
        reduced = false,
    ): void {
        fixture.componentRef.setInput('rows', rows);
        fixture.componentRef.setInput('hits', hits);
        fixture.componentRef.setInput('notes', NOTES);
        fixture.componentRef.setInput('songMs', songMs);
        fixture.componentRef.setInput('reduced', reduced);
        fixture.detectChanges();
    }

    const $ = (selector: string) => (fixture.nativeElement as HTMLElement).querySelector<HTMLElement>(selector);
    const $$ = (selector: string) =>
        Array.from((fixture.nativeElement as HTMLElement).querySelectorAll<HTMLElement>(selector));

    it('draws nothing at all with nobody else dancing', () => {
        render([SELF]);
        expect($('section')).toBeNull();
    });

    it('draws a strip per dancer, bounded and in order, each a named shake button', () => {
        render([SELF, row('a', { score: 300, combo: 7 }), row('b', { name: null }), row('c'), row('d')]);

        // Not a live region, and nothing inside it is either.
        expect($$('[aria-live], [role]')).toEqual([]);
        expect($$('.peer').map(el => el.dataset['peer'])).toEqual(['a', 'b', 'c']);
        // Each preview is a real button with a name (doc 72 section 6); what it
        // draws is decoration, hidden from the accessibility tree.
        for (const peer of $$('.peer')) {
            expect(peer.tagName).toBe('BUTTON');
            expect(peer.getAttribute('aria-label')).toMatch(/^story\.rhythm\.nudge\.shake/);
            expect(peer.querySelector('.peer-line')!.getAttribute('aria-hidden')).toBe('true');
            expect(peer.querySelector('.track')!.getAttribute('aria-hidden')).toBe('true');
        }
        expect($('button.cheer')!.getAttribute('aria-label')).toBe('story.rhythm.nudge.cheerLabel');

        const [a, b] = $$('.peer');
        expect(a!.querySelector('.peer-name')!.textContent).toBe('Name-a');
        expect(a!.querySelector('.peer-stats')!.textContent).toBe('story.rhythm.party.stats{"score":300,"combo":7}');
        expect(b!.querySelector('.peer-name')!.textContent).toBe('story.rhythm.party.unnamed');
        // Four lanes each, in lane order, each with its arrow.
        expect(Array.from(a!.querySelectorAll<HTMLElement>('.lane')).map(el => el.dataset['lane'])).toEqual([
            ...RHYTHM_LANES,
        ]);
        expect(a!.querySelectorAll('.lane app-rhythm-arrow').length).toBe(4);
    });

    it('turns a click into a shake of that dancer, and the cheer into a cheer', () => {
        const shakes: string[] = [];
        let cheers = 0;
        fixture.componentInstance.shake.subscribe(id => shakes.push(id));
        fixture.componentInstance.cheer.subscribe(() => cheers++);
        render([SELF, row('a'), row('b')]);
        $$('.peer')[1]!.click();
        $('button.cheer')!.click();
        expect(shakes).toEqual(['b']);
        expect(cheers).toBe(1);
    });

    it('marks the pad target, a cooling preview, and the latest judgement live', () => {
        fixture.componentRef.setInput('target', 'b');
        fixture.componentRef.setInput('cooling', new Set(['a']));
        // Note 8 is at 9 s; at 9.4 s that hit is fresh.
        render([SELF, row('a'), row('b')], new Map([['a', [{ note: 8, judgement: 'great' as const }]]]), 9_400);
        const [a, b] = $$('.peer');
        expect(b!.dataset['target']).toBe('true');
        expect(a!.dataset['target']).toBeUndefined();
        expect(a!.getAttribute('aria-disabled')).toBe('true');
        expect(b!.getAttribute('aria-disabled')).toBeNull();
        expect(a!.querySelector('.peer-judge')!.textContent!.trim()).toBe('story.rhythm.ui.judge.great');
        expect(b!.querySelector('.peer-judge')).toBeNull();
    });

    it('asks the party who is still in it', () => {
        fixture.componentRef.setInput('partyMate', (peerId: string) => peerId !== 'a');
        render([SELF, row('a'), row('b')]);
        expect($$('.peer').map(el => el.dataset['peer'])).toEqual(['b', 'a']);
    });

    it('gives every judgement a shape of its own, not just a colour', () => {
        const judgements: RhythmJudgement[] = ['perfect', 'great', 'good', 'miss'];
        // Notes 6..9 are at 7..10 s in lanes up, right, left, down.
        render([SELF, row('a')], new Map([['a', judgements.map((judgement, i) => ({ note: 6 + i, judgement }))]]));

        const pip = (judgement: RhythmJudgement) => $(`.pip[data-judgement="${judgement}"]`)!;
        const style = (judgement: RhythmJudgement) => getComputedStyle(pip(judgement));
        for (const judgement of judgements) expect(pip(judgement)).not.toBeNull();

        const filled = (judgement: RhythmJudgement) =>
            !['', 'transparent', 'rgba(0, 0, 0, 0)'].includes(style(judgement).backgroundColor);

        // A diamond, a dot, a ring, and a cross (two bars, its ::before/::after).
        expect(style('perfect').transform).toBe('rotate(45deg)');
        expect(style('perfect').borderRadius).toBe('');
        expect(filled('perfect')).toBe(true);
        expect(style('great').borderRadius).toBe('50%');
        expect(style('great').borderStyle).not.toBe('solid');
        expect(filled('great')).toBe(true);
        expect(style('good').borderRadius).toBe('50%');
        expect(style('good').borderStyle).toBe('solid');
        expect(filled('good')).toBe(false);
        expect(style('miss').borderRadius).toBe('');
        expect(filled('miss')).toBe(false);
        const css = Array.from(document.head.querySelectorAll('style'))
            .map(el => el.textContent)
            .join('\n');
        expect(css).toMatch(/\.pip\[data-judgement=['"]?miss['"]?\]\[[^\]]+\]::before/);
        expect(css).toMatch(/\.pip\[data-judgement=['"]?miss['"]?\]\[[^\]]+\]::after/);
    });

    it('positions a pip down its lane by note time, and in place under reduced motion', () => {
        const hits = new Map([['a', [{ note: 8, judgement: 'great' as const }]]]); // 9 s, left
        render([SELF, row('a')], hits, 10_500);
        const pip = () => $('.lane[data-lane="left"] .pip')!;
        expect(parseFloat(pip().style.top)).toBeCloseTo((1_500 / WINDOW) * 100, 6);

        render([SELF, row('a')], hits, 10_500, true);
        expect(parseFloat(pip().style.top)).toBe(0);
        render([SELF, row('a')], hits, 11_500, true);
        expect(parseFloat(pip().style.top)).toBe(0);
    });
});
