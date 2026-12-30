import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { TestBed } from '@angular/core/testing';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { TranslationService } from '@singularity/ngx-utils';
import type { MoveBoxSize } from '../../config/list-rows.config';
import { MOVE_RANGE_SHORT_KEYS, moveDetails, pmdGenerations } from '../../lib/pokemon-data';
import { APP_ROOT } from '../../../../testing/ui-font-metrics';
import type { MoveRowPp } from '../move-row/move-row-label';
import { MOVE_BOX_LINES, MoveBoxComponent } from './move-box.component';

/** The English pack, so the words asserted are the words shipped, and a missing key comes out raw. */
const EN = JSON.parse(readFileSync(join(APP_ROOT, 'public/i18n/en.json'), 'utf8')) as Record<string, unknown>;

function lookup(key: string): string | undefined {
    let node: unknown = EN;
    for (const part of key.split('.')) {
        if (!node || typeof node !== 'object') return undefined;
        node = (node as Record<string, unknown>)[part];
    }
    return typeof node === 'string' ? node : undefined;
}

/** The game's translator over the English pack: params filled, a missing key returned as itself. */
function instant(key: string, params?: Record<string, unknown>): string {
    const text = lookup(key) ?? key;
    return text.replace(/\{\{\s*(\w+)\s*\}\}/g, (_all, name: string) => String(params?.[name] ?? ''));
}

/** Every move the registry knows, as the lists name them. */
const ALL_MOVES = [...pmdGenerations.get(9).moves].map(move => move.name);

interface BoxInputs {
    move: string;
    pp?: MoveRowPp | null;
    rankPoints?: number;
    hint?: string;
    size?: MoveBoxSize;
    compare?: boolean;
}

describe('MoveBoxComponent (doc 85 §3)', () => {
    function render(inputs: BoxInputs) {
        TestBed.resetTestingModule();
        TestBed.configureTestingModule({
            imports: [TranslateModule.forRoot()],
            providers: [{ provide: TranslationService, useValue: { instant } }],
        });
        const translate = TestBed.inject(TranslateService);
        translate.setTranslation('en', EN);
        translate.use('en');
        const fixture = TestBed.createComponent(MoveBoxComponent);
        const set = (next: BoxInputs) => {
            fixture.componentRef.setInput('move', next.move);
            fixture.componentRef.setInput('pp', next.pp ?? null);
            fixture.componentRef.setInput('rankPoints', next.rankPoints);
            fixture.componentRef.setInput('hint', next.hint ?? '');
            fixture.componentRef.setInput('compare', next.compare ?? false);
            if (next.size) fixture.componentRef.setInput('size', next.size);
            fixture.detectChanges();
        };
        set(inputs);
        const box = fixture.nativeElement as HTMLElement;
        const text = (selector: string) => box.querySelector(selector)?.textContent?.replace(/\s+/g, ' ').trim() ?? null;
        const stat = (name: string) => text(`[data-stat="${name}"] .value`);
        /** The lines the box spends: one each, and the rank line's and effect's share. */
        const lines = () => {
            const shared = box.querySelector<HTMLElement>('.text');
            return (
                box.querySelectorAll('.line').length +
                (shared ? Number(shared.style.getPropertyValue('--move-box-text-lines')) : 0)
            );
        };
        return { fixture, box, text, stat, lines, set };
    }

    it('shows, in order: the type chip and category, the four values, the rank line, then the effect', () => {
        const { box, text, stat } = render({ move: 'Ember', pp: { now: 22, max: 25 }, rankPoints: 32 });
        const parts = [...box.children].map(child => child.classList[1] ?? child.classList[0]);
        expect(parts).toEqual(['head', 'stats', 'text']);
        expect(box.querySelector('.head app-type-chip')!.textContent!.trim()).toBe('Fire');
        expect(text('.category')).toBe('Special');
        expect([...box.querySelectorAll('.stat .label')].map(label => label.textContent!.trim())).toEqual([
            'Power',
            'Range',
            'PP',
            'Accuracy',
        ]);
        expect(stat('power')).toBe('40');
        expect(stat('accuracy')).toBe('100%');
        expect(stat('range')).toBe(instant(MOVE_RANGE_SHORT_KEYS[moveDetails('Ember').range]));
        expect(stat('pp')).toBe('22/25');
        // Real spaces between the words, so neither the screen nor the list
        // row's description runs them together ("Power40").
        const range = instant(MOVE_RANGE_SHORT_KEYS[moveDetails('Ember').range]);
        expect(box.querySelector('.head')!.textContent).toBe('Fire Special');
        expect(box.querySelector('.stats')!.textContent).toBe(`Power 40 Range ${range} PP 22/25 Accuracy 100%`);
        // The rank line first, then the effect, registry English said as English.
        expect(text('.rank')).toMatch(/^Rank 2 \(32 \/ 50\): /);
        expect(text('.desc')).toBe(moveDetails('Ember').description!);
        expect(box.querySelector('.desc')!.getAttribute('lang')).toBe('en');
        expect(box.querySelector('app-type-chip')!.getAttribute('lang')).toBe('en');
        expect(box.getAttribute('data-move')).toBe('Ember');
    });

    it('starts with the move’s name only in a box to compare', () => {
        const { box, text, set } = render({ move: 'Ember' });
        expect(box.querySelector('.name')).toBeNull();
        set({ move: 'Ember', compare: true });
        expect(box.querySelector('.name')!.getAttribute('lang')).toBe('en');
        expect(text('.head')).toBe('Ember Fire Special');
    });

    it('says a Status move has no power, and a sure hit never misses', () => {
        const { text, stat } = render({ move: 'Growl', pp: { now: 40, max: 40 } });
        expect(text('.category')).toBe('Status');
        expect(stat('power')).toBe('None');
        const sure = ALL_MOVES.find(name => moveDetails(name).accuracy === 0)!;
        const other = render({ move: sure });
        expect(other.stat('accuracy')).toBe('Never misses');
    });

    it('shows the move’s own max PP where the list carries no PP (the hub’s Moves page)', () => {
        const { stat } = render({ move: 'Ember', pp: null });
        expect(stat('pp')).toBe(String(moveDetails('Ember').maxPp));
    });

    it('draws no rank line where the list shows no rank, and says a move that does not rank', () => {
        expect(render({ move: 'Ember' }).box.querySelector('.rank')).toBeNull();
        expect(render({ move: 'Struggle', rankPoints: 0 }).text('.rank')).toBe(instant('story.moveRank.excluded'));
    });

    it('says the page’s hint on its own line, last', () => {
        const { box, text } = render({ move: 'Ember', hint: 'Charmander never uses a move you switch off.' });
        expect(text('.hint')).toBe('Charmander never uses a move you switch off.');
        expect(box.lastElementChild!.classList).toContain('hint');
    });

    it('never shows a raw range id or i18n key, for any move in the registry', () => {
        const ids = Object.keys(MOVE_RANGE_SHORT_KEYS);
        const { box, stat, set } = render({ move: ALL_MOVES[0], rankPoints: 120 });
        const leaks: string[] = [];
        for (const move of ALL_MOVES) {
            set({ move, pp: { now: 5, max: 10 }, rankPoints: 120 });
            const range = stat('range') ?? '';
            const all = box.textContent ?? '';
            if (
                ids.includes(range) ||
                /\b(?:front|around)-\w+/.test(range) ||
                range !== instant(MOVE_RANGE_SHORT_KEYS[moveDetails(move).range]) ||
                /\b(?:story|dungeon)\.[\w-]+\.[\w.-]+/.test(all)
            ) {
                leaks.push(`${move}: ${range}`);
            }
        }
        expect(leaks).toEqual([]);
        expect(ALL_MOVES.length).toBeGreaterThan(800);
    });

    it('is the same fixed height for every move: the lines it spends always add up to MOVE_BOX_LINES', () => {
        // The longest effect in the registry, a Status move, a move with no
        // rank, one with a rank line, and a page hint.
        const longest = ALL_MOVES.reduce((best, name) =>
            (moveDetails(name).description ?? '').length > (moveDetails(best).description ?? '').length ? name : best,
        );
        const cases: BoxInputs[] = [
            { move: longest, pp: { now: 1, max: 5 }, rankPoints: 250 },
            { move: 'Growl', pp: { now: 40, max: 40 } },
            { move: 'Ember' },
            { move: 'Ember', rankPoints: 32, hint: 'hint' },
            { move: longest, hint: 'hint' },
        ];
        const { box, lines, set } = render(cases[0]);
        for (const inputs of [...cases, ...ALL_MOVES.map(move => ({ move, rankPoints: 0 }))]) {
            set(inputs);
            expect(lines(), JSON.stringify(inputs)).toBe(MOVE_BOX_LINES.compact);
            // Nothing in the box sets a height of its own: the panel's
            // .move-box rule is the box's one height, in the lines it sets.
            expect(box.style.height).toBe('');
            expect(box.style.getPropertyValue('--move-box-lines')).toBe(String(MOVE_BOX_LINES.compact));
        }
        const source = readFileSync(join(APP_ROOT, 'src/app/shared/components/move-box/move-box.component.ts'), 'utf8');
        expect(source).not.toMatch(/:host\s*\{[^}]*\bheight:/);
        expect(source).toMatch(/:host\s*\{[^}]*overflow:\s*hidden/);
        expect(source).toMatch(/\n\s*\.line\s*\{[^}]*white-space:\s*var\(--move-box-white-space, nowrap\)/);
        expect(source).toMatch(/\.text\s*\{[^}]*-webkit-line-clamp:\s*var\(--move-box-clamp, var\(--move-box-text-lines, 1\)\)/);
    });

    it('draws the full details panel in its taller slot when Q3 is answered "full"', () => {
        const { box, text } = render({ move: 'Ember', pp: { now: 22, max: 25 }, rankPoints: 32, size: 'full' });
        expect(box.getAttribute('data-size')).toBe('full');
        expect(box.style.getPropertyValue('--move-box-lines')).toBe(String(MOVE_BOX_LINES.full));
        expect(box.querySelector('app-move-details [data-field="target"]')).not.toBeNull();
        expect(box.querySelector('.stats')).toBeNull();
        // The rank line is kept under it (doc 87).
        expect(text('.rank')).toMatch(/^Rank 2 /);
    });
});
