import { TestBed } from '@angular/core/testing';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { contrastRatio, mixHex } from '../../config/type-colours.config';
import { MOVE_RANK_POINTS_CAP, moveRankProgress } from '../../lib/pokemon-data';
import { MoveRankMeterComponent } from './move-rank-meter.component';

/** The app's own files, from the app root or the superproject's. */
function appFile(path: string): string {
    return readFileSync(
        ['', 'apps/pmd-online'].map(base => join(process.cwd(), base, path)).find(existsSync)!,
        'utf8',
    );
}

/** The English pack, so the wording asserted is the wording shipped. */
const EN = JSON.parse(appFile('public/i18n/en.json')) as Record<string, unknown>;
const STYLES = appFile('src/styles.scss');
const SOURCE = appFile('src/app/shared/components/move-rank/move-rank-meter.component.ts');

/** A `:root` hex token, through any `var(--other)` it is spelled as. */
function token(name: string): string {
    const alias = new RegExp(`^\\s*--${name}:\\s*var\\(--([a-z0-9-]+)\\);`, 'im').exec(STYLES)?.[1];
    if (alias) return token(alias);
    const value = new RegExp(`^\\s*--${name}:\\s*(#[0-9a-f]{6});`, 'im').exec(STYLES)?.[1];
    expect(value, `styles.scss declares --${name}`).toBeDefined();
    return value!.toLowerCase();
}

describe('MoveRankMeterComponent (doc 87 §7)', () => {
    beforeEach(() => {
        TestBed.configureTestingModule({ imports: [MoveRankMeterComponent, TranslateModule.forRoot()] });
        const translate = TestBed.inject(TranslateService);
        translate.setTranslation('en', EN);
        translate.use('en');
    });

    function render(points: number, opts: { meter?: boolean; label?: string; compact?: boolean } = {}): HTMLElement {
        const fixture = TestBed.createComponent(MoveRankMeterComponent);
        fixture.componentRef.setInput('progress', moveRankProgress(points));
        if (opts.meter !== undefined) fixture.componentRef.setInput('meter', opts.meter);
        if (opts.label !== undefined) fixture.componentRef.setInput('label', opts.label);
        if (opts.compact !== undefined) fixture.componentRef.setInput('compact', opts.compact);
        fixture.detectChanges();
        return fixture.nativeElement as HTMLElement;
    }

    const text = (el: HTMLElement, selector: string): string | undefined =>
        el.querySelector(selector)?.textContent?.trim();

    it('draws the chip and fills the bar to the share of this rank', () => {
        const el = render(32);
        expect(text(el, '.chip')).toBe('R2');
        expect((el.querySelector('.fill') as HTMLElement).style.width).toBe('48.6%');
        expect(el.querySelector('.max-word')).toBeNull();
        expect(el.getAttribute('data-rank')).toBe('2');
    });

    it('keeps its room for a move that does not rank, and says and shows nothing', () => {
        const fixture = TestBed.createComponent(MoveRankMeterComponent);
        fixture.componentRef.setInput('progress', null);
        fixture.detectChanges();
        const el = fixture.nativeElement as HTMLElement;
        expect(el.classList).toContain('blank');
        expect(SOURCE).toMatch(/:host\(\.blank\) \{\s*visibility: hidden;/);
        expect(el.querySelector('.sr-only')).toBeNull();
        expect(el.getAttribute('data-rank')).toBeNull();
        expect(render(32).classList).not.toContain('blank');
    });

    it('is full and reads "Max" at rank 5', () => {
        const el = render(MOVE_RANK_POINTS_CAP);
        expect(text(el, '.chip')).toBe('R5');
        expect((el.querySelector('.fill') as HTMLElement).style.width).toBe('100%');
        expect(text(el, '.max-word')).toBe('Max');
        expect(el.classList).toContain('max');
    });

    it('compact (the move cards, the wheel): the same chip and bar, no "Max" word, and the words still say Max', () => {
        const el = render(MOVE_RANK_POINTS_CAP, { compact: true });
        expect(el.classList).toContain('compact');
        expect(text(el, '.chip')).toBe('R5');
        expect((el.querySelector('.fill') as HTMLElement).style.width).toBe('100%');
        expect(el.querySelector('.max-word')).toBeNull();
        expect(text(el, '.sr-only')).toBe(', Rank 5 of 5, Max');
        expect(render(32).classList).not.toContain('compact');
    });

    it('in a focused row, hides what it draws and puts its numbers in hidden words the row\'s name takes up', () => {
        const el = render(32);
        for (const drawn of ['.chip', '.track', '.body > *']) {
            for (const node of el.querySelectorAll(drawn)) expect(node.getAttribute('aria-hidden')).toBe('true');
        }
        expect(text(el, '.sr-only')).toBe(', Rank 2 of 5, 32 of 50 points');
        expect(el.querySelector('[role="meter"]')).toBeNull();
        expect(text(render(MOVE_RANK_POINTS_CAP), '.sr-only')).toBe(', Rank 5 of 5, Max');
    });

    it('where the row is not a control, is a meter of its own, heard once', () => {
        const el = render(32, { meter: true, label: 'Thunderbolt rank' });
        const meter = el.querySelector('[role="meter"]')!;
        expect(meter.getAttribute('aria-label')).toBe('Thunderbolt rank');
        expect(meter.getAttribute('aria-valuemin')).toBe('15');
        expect(meter.getAttribute('aria-valuemax')).toBe('50');
        expect(meter.getAttribute('aria-valuenow')).toBe('32');
        expect(meter.getAttribute('aria-valuetext')).toBe('Rank 2 of 5, 32 of 50 points');
        // No second copy in hidden words.
        expect(el.querySelector('.sr-only')).toBeNull();

        const top = render(MOVE_RANK_POINTS_CAP, { meter: true, label: 'Tackle rank' }).querySelector('[role="meter"]')!;
        expect(top.getAttribute('aria-valuenow')).toBe(String(MOVE_RANK_POINTS_CAP));
        expect(top.getAttribute('aria-valuemax')).toBe(String(MOVE_RANK_POINTS_CAP));
        expect(top.getAttribute('aria-valuetext')).toBe('Rank 5 of 5, Max');
    });

    describe('the bar\'s track and fill, 3:1 against the row (WCAG 1.4.11)', () => {
        /**
         * Every ground a move row stands on: the panel's navy at both ends
         * of its gradient, and each with the cursor row's 15% white wash
         * (pmd-menu-panel.scss, the ground menu's active-row token).
         */
        const panelBg = token('pmd-panel-bg');
        const panelTop = token('pmd-panel-top');
        const rows = [panelBg, panelTop, mixHex('#ffffff', panelBg, 0.15), mixHex('#ffffff', panelTop, 0.15)];

        it('draws its edge in --pmd-info, its well in the panel navy and its fill in --pmd-gold', () => {
            expect(SOURCE).toMatch(/border: [^;]*var\(--pmd-info\)/);
            expect(SOURCE).toMatch(/\.track \{[^}]*background: var\(--pmd-panel-bg\)/);
            expect(SOURCE).toMatch(/\.fill \{[^}]*background: var\(--pmd-gold\)/);
        });

        it('holds the track\'s edge and the fill at 3:1 or more on every row ground', () => {
            for (const row of rows) {
                expect(contrastRatio(token('pmd-info'), row), `track edge on ${row}`).toBeGreaterThanOrEqual(3);
                expect(contrastRatio(token('pmd-gold'), row), `fill on ${row}`).toBeGreaterThanOrEqual(3);
            }
        });

        it('holds the fill at 3:1 or more against the empty well beside it', () => {
            expect(contrastRatio(token('pmd-gold'), panelBg)).toBeGreaterThanOrEqual(3);
        });
    });
});
