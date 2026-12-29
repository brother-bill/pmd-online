import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { TranslationService } from '@singularity/ngx-utils';
import EN from '../../../../../public/i18n/en.json';
import ES from '../../../../../public/i18n/es.json';
import { PAGE_LANGUAGE } from '../../../core/services/i18n/page-language';
import { moveRankProgress } from '../../lib/pokemon-data';
import { MoveColumnsDirective, type MoveColumnsEntry } from './move-columns.directive';

@Component({
    standalone: true,
    imports: [MoveColumnsDirective],
    template: `<ul [appMoveColumns]="moves()" #columns="appMoveColumns">{{ columns.ranked() }}</ul>`,
})
class HostComponent {
    readonly moves = signal<readonly (MoveColumnsEntry | null)[]>([]);
}

describe('MoveColumnsDirective', () => {
    const language = signal('en');

    async function render(moves: readonly (MoveColumnsEntry | null)[]) {
        language.set('en');
        TestBed.configureTestingModule({
            imports: [HostComponent, TranslateModule.forRoot()],
            providers: [{ provide: PAGE_LANGUAGE, useValue: language }],
        });
        const translate = TestBed.inject(TranslateService);
        translate.setTranslation('en', EN);
        translate.setTranslation('es', ES);
        translate.use('en');
        expect(TestBed.inject(TranslationService)).toBeDefined();
        const fixture = TestBed.createComponent(HostComponent);
        fixture.componentInstance.moves.set(moves);
        await fixture.whenStable();
        const list = (fixture.nativeElement as HTMLElement).querySelector('ul')!;
        return { fixture, translate, list, column: (name: string) => list.style.getPropertyValue(`--move-col-${name}`) };
    }

    const LIST = ['Thunder Wave', 'Ember', 'Scratch', 'Double-Edge', 'Swords Dance'].map(name => ({ name }));

    it('hands down each column\'s entries for the whole list', async () => {
        const { column } = await render(LIST);
        expect(column('name')).toBe('"Thunder Wave\\a Scratch\\a Double-Edge\\a Swords Dance"');
        expect(column('type')).toBe('"Electric\\a Fire\\a Normal"');
        expect(column('power')).toContain('120');
        expect(column('accuracy')).toContain('Never misses');
        expect(column('state')).toBe('none');
        expect(column('mark')).toBe('none');
    });

    it('takes the row\'s PP, state and mark, no PP where the list shows none, and skips plain rows', async () => {
        const { column } = await render([
            null,
            { name: 'Ember', pp: { now: 7, max: 25 }, state: 'Sealed', mark: 'Hits allies' },
            { name: 'Growl', pp: null },
        ]);
        expect(column('pp')).toBe('"7/25"');
        expect(column('state')).toBe('"Sealed"');
        expect(column('mark')).toBe('"Hits allies"');
    });

    it('says whether any move ranks, and keeps room for "Max" only where one is there', async () => {
        const { list, fixture, column } = await render([{ name: 'Ember', rank: moveRankProgress(20) }, { name: 'Growl', rank: null }]);
        expect(list.textContent).toBe('true');
        expect(column('rank')).toBe('"R2"');
        expect(column('rank-max')).toBe('none');
        fixture.componentInstance.moves.set([{ name: 'Ember', rank: moveRankProgress(250) }]);
        await fixture.whenStable();
        expect(column('rank-max')).toBe('"Max"');
        fixture.componentInstance.moves.set([{ name: 'Growl' }]);
        await fixture.whenStable();
        expect(list.textContent).toBe('false');
    });

    it('follows a language switch', async () => {
        const { column, translate, fixture } = await render(LIST);
        translate.use('es');
        language.set('es');
        await fixture.whenStable();
        expect(column('category')).toContain('Especial');
    });
});
