import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { MOVE_ROW_TINT } from '../../config/list-rows.config';
import { typeTint } from '../../config/type-colours.config';
import { DHUD_PANEL_BG } from '../../config/ui-colours.config';
import { TypeIconSheetService } from '../type-icon/type-icon-sheet.service';
import type { MoveCategory } from './move-category-icon.component';
import type { MoveRowPp } from './move-row-label';
import { MoveRowComponent } from './move-row.component';

/** The row in a host, as a list draws it: a trailing mark projected in. */
@Component({
    standalone: true,
    imports: [MoveRowComponent],
    template: `
        <app-move-row
            [name]="name()"
            [type]="type()"
            [category]="category()"
            [power]="power()"
            [pp]="pp()"
            [state]="state()"
            [stateAlert]="stateAlert()">
            <span class="host-mark">Hits allies</span>
        </app-move-row>
    `,
})
class HostComponent {
    readonly name = signal('Ember');
    readonly type = signal('Fire');
    readonly category = signal<MoveCategory>('Special');
    readonly power = signal(40);
    readonly pp = signal<MoveRowPp | null>({ now: 22, max: 25 });
    readonly state = signal('');
    readonly stateAlert = signal(false);
}

/** `rgb(r, g, b)` as the DOM reports a style, from `#rrggbb`. */
function rgb(hex: string): string {
    const [r, g, b] = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16));
    return `rgb(${r}, ${g}, ${b})`;
}

describe('MoveRowComponent (doc 85 §3)', () => {
    function render(set: (host: HostComponent) => void = () => undefined) {
        TestBed.configureTestingModule({
            imports: [HostComponent],
            providers: [{ provide: TypeIconSheetService, useValue: { ready: () => false, url: '' } }],
        });
        const fixture = TestBed.createComponent(HostComponent);
        set(fixture.componentInstance);
        fixture.detectChanges();
        const row = (fixture.nativeElement as HTMLElement).querySelector<HTMLElement>('app-move-row')!;
        const text = (selector: string) => row.querySelector(selector)?.textContent?.trim() ?? null;
        return { fixture, row, text };
    }

    it('draws, left to right: edge, type badge, name, state, host marks, category, power, PP', () => {
        const { row } = render();
        const parts = [...row.children].map(child => child.classList[0] ?? child.tagName.toLowerCase());
        expect(parts).toEqual(['edge', 'type-icon', 'name-col', 'state-col', 'marks', 'cols']);
        expect([...row.querySelectorAll('.cols > .col')].map(col => col.classList[1])).toEqual(['cat', 'power', 'pp']);
    });

    it('prints the name in English, the power and PP as now/max', () => {
        const { row, text } = render();
        expect(row.querySelector('.name')!.getAttribute('lang')).toBe('en');
        expect(text('.name')).toBe('Ember');
        expect(text('.power')).toBe('40');
        expect(text('.pp')).toBe('22/25');
        expect(row.querySelector('.pp.empty')).toBeNull();
        expect(row.querySelector('app-type-icon')!.getAttribute('data-type')).toBe('Fire');
        expect(row.querySelector('app-move-category-icon')!.getAttribute('data-category')).toBe('Special');
    });

    it('prints a dash for a Status move\'s power', () => {
        const { text } = render(host => {
            host.name.set('Growl');
            host.type.set('Normal');
            host.category.set('Status');
            host.power.set(0);
        });
        expect(text('.power')).toBe('—');
    });

    it('shows PP at 0 as empty, and an empty column where the host has no PP', () => {
        const dry = render(host => host.pp.set({ now: 0, max: 25 }));
        expect(dry.row.querySelector('.pp.empty')!.textContent!.trim()).toBe('0/25');
        TestBed.resetTestingModule();
        const none = render(host => host.pp.set(null));
        expect(none.text('.pp')).toBe('');
        expect(none.row.querySelector('.pp.empty')).toBeNull();
    });

    it('shows the host\'s state word only when there is one, alert when it says so', () => {
        expect(render().row.querySelector('.state')).toBeNull();
        TestBed.resetTestingModule();
        const sealed = render(host => {
            host.state.set('Sealed');
            host.stateAlert.set(true);
        });
        expect(sealed.text('.state.alert')).toBe('Sealed');
        TestBed.resetTestingModule();
        const on = render(host => host.state.set('On'));
        expect(on.text('.state')).toBe('On');
        expect(on.row.querySelector('.state.alert')).toBeNull();
    });

    it('takes the host\'s trailing marks into its marks slot, after the name', () => {
        const { row } = render();
        expect(row.querySelector('.marks > .host-mark')!.textContent).toBe('Hits allies');
    });

    it('draws its edge in the type\'s accent, the move card\'s 3:1 edge', () => {
        for (const type of ['Fire', 'Water', 'Dark', 'Fairy', '???']) {
            TestBed.resetTestingModule();
            const { row } = render(host => host.type.set(type));
            const edge = row.querySelector<HTMLElement>('.edge')!;
            expect(edge.style.background, type).toBe(rgb(typeTint(type, DHUD_PANEL_BG).accent));
        }
    });

    it('hides the edge, the badge and the glyph from a screen reader, and holds no control', () => {
        const { row } = render();
        expect(row.querySelector('.edge')!.getAttribute('aria-hidden')).toBe('true');
        expect(row.querySelector('app-type-icon')!.getAttribute('aria-hidden')).toBe('true');
        expect(row.querySelector('.cat')!.getAttribute('aria-hidden')).toBe('true');
        expect(row.querySelector('app-move-category-icon')!.getAttribute('aria-hidden')).toBe('true');
        expect(row.querySelector('button, a, input, select, textarea, [tabindex]')).toBeNull();
    });

    it('tints no whole row while Q4 stays no (MOVE_ROW_TINT)', () => {
        expect(MOVE_ROW_TINT).toBe(false);
        expect(render().row.style.background).toBe('');
    });
});
