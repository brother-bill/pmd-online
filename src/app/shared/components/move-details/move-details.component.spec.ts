import { TestBed } from '@angular/core/testing';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { MoveDetailsComponent } from './move-details.component';

/** The English pack, so the wording asserted is the wording shipped. */
const EN = JSON.parse(
    readFileSync(
        ['public/i18n', 'apps/pmd-online/public/i18n']
            .map(base => join(process.cwd(), base, 'en.json'))
            .find(existsSync)!,
        'utf8',
    ),
) as Record<string, unknown>;

describe('MoveDetailsComponent', () => {
    beforeEach(() => {
        TestBed.configureTestingModule({ imports: [MoveDetailsComponent, TranslateModule.forRoot()] });
        const translate = TestBed.inject(TranslateService);
        translate.setTranslation('en', EN);
        translate.use('en');
    });

    function render(move: string | null, id = 'move-details-test'): HTMLElement {
        const fixture = TestBed.createComponent(MoveDetailsComponent);
        fixture.componentRef.setInput('id', id);
        fixture.componentRef.setInput('move', move);
        fixture.detectChanges();
        return fixture.nativeElement as HTMLElement;
    }

    /** One field as the reader hears it: its label, then its value. */
    function field(el: HTMLElement, name: string): { label: string; value: string } {
        const row = el.querySelector(`[data-field="${name}"]`);
        if (!row) throw new Error(`no ${name} field`);
        return {
            label: row.querySelector('dt')!.textContent!.trim(),
            value: row.querySelector('dd')!.textContent!.trim(),
        };
    }

    it('puts its id on the host, for a move button to describe itself by', () => {
        const el = render('Flamethrower', 'army-move-details');
        expect(el.id).toBe('army-move-details');
        expect(el.getAttribute('data-move')).toBe('Flamethrower');
    });

    it('renders every field of a damaging move, each labelled', () => {
        const el = render('Flamethrower');
        expect(el.querySelector('[data-field="name"]')!.textContent!.trim()).toBe('Flamethrower');
        expect(field(el, 'type')).toEqual({ label: 'Type', value: 'Fire' });
        expect(field(el, 'category')).toEqual({ label: 'Category', value: 'Special' });
        expect(field(el, 'power')).toEqual({ label: 'Power', value: '90' });
        expect(field(el, 'accuracy')).toEqual({ label: 'Accuracy', value: '100%' });
        expect(field(el, 'pp')).toEqual({ label: 'PP', value: '12' });
        expect(field(el, 'range')).toEqual({
            label: 'Range',
            value: 'A straight line up to 10 tiles, stopping at the first Pokémon',
        });
        expect(field(el, 'target')).toEqual({ label: 'Targets', value: 'Foes' });
        expect(field(el, 'description').label).toBe('Effect');
        expect(field(el, 'description').value).toMatch(/^Hits a target from range\./);
    });

    it('shows the type as a type chip', () => {
        const chip = render('Flamethrower').querySelector('[data-field="type"] app-type-chip')!;
        expect(chip.getAttribute('data-type')).toBe('Fire');
    });

    it('marks the registry English as English', () => {
        const el = render('Flamethrower');
        expect(el.querySelector('[data-field="name"]')!.getAttribute('lang')).toBe('en');
        expect(el.querySelector('[data-field="type"] dd')!.getAttribute('lang')).toBe('en');
        expect(el.querySelector('[data-field="description"] dd')!.getAttribute('lang')).toBe('en');
        // The words this app translates carry no lang of their own.
        expect(el.querySelector('[data-field="range"] dd')!.hasAttribute('lang')).toBe(false);
    });

    it('gives a status move no power, and a self move its own range and target', () => {
        const sleep = render('Sleep Powder');
        expect(field(sleep, 'category').value).toBe('Status');
        expect(field(sleep, 'power').value).toBe('None');
        expect(field(sleep, 'accuracy').value).toBe('80%'); // EoS's, not mainline's 75
        expect(field(sleep, 'range').value).toBe('All 8 tiles around the user');

        const dance = render('Swords Dance');
        expect(field(dance, 'range').value).toBe('The user');
        expect(field(dance, 'target').value).toBe('The user');
    });

    it('says a sure-hit move never misses rather than 0%', () => {
        expect(field(render('Aerial Ace'), 'accuracy').value).toBe('Never misses');
    });

    it('holds no control, so it adds no tab stop to its host', () => {
        const el = render('Flamethrower');
        expect(el.querySelectorAll('button, a, input, select, textarea, [tabindex]')).toHaveLength(0);
    });

    it('stays in place with one line when no move is active', () => {
        const el = render(null, 'army-move-details');
        expect(el.id).toBe('army-move-details');
        expect(el.querySelector('dl')).toBeNull();
        expect(el.textContent!.trim()).toBe('Pick a move to see what it does.');
    });
});
