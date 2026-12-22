import { TestBed } from '@angular/core/testing';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import ES_PACK from '../../../../../../../public/i18n/es.json';
import { EN_PACK } from '../../../../../../testing/en-pack';
import { SaveCorrectionDialogComponent, type SaveCorrectionDialogData } from './save-correction-dialog.component';

/** "Your save was corrected": one notice listing every value the server clamped, before and after. */

async function render(data: SaveCorrectionDialogData, lang: 'en' | 'es' = 'en') {
    const close = vi.fn();
    await TestBed.configureTestingModule({
        imports: [SaveCorrectionDialogComponent, TranslateModule.forRoot()],
        providers: [
            { provide: DialogRef, useValue: { close, config: {} } },
            { provide: DIALOG_DATA, useValue: data },
        ],
    }).compileComponents();
    const translate = TestBed.inject(TranslateService);
    translate.setTranslation('en', EN_PACK as Record<string, string>);
    translate.setTranslation('es', ES_PACK);
    translate.use(lang);
    document.documentElement.lang = lang;
    const fixture = TestBed.createComponent(SaveCorrectionDialogComponent);
    fixture.detectChanges();
    return { el: fixture.nativeElement as HTMLElement, close };
}

describe('SaveCorrectionDialogComponent', () => {
    afterEach(() => {
        TestBed.resetTestingModule();
        document.documentElement.lang = 'en';
    });

    it('lists each corrected value, named in words, before and after', async () => {
        const { el } = await render({
            clamps: [
                { path: 'profile.money', before: -500, after: 0, subject: null },
                { path: 'roster.0.level', before: 140, after: 100, subject: 'Pikachu' },
                { path: 'mystery.field', before: 3, after: 1, subject: null },
            ],
            appealUrl: null,
        });
        expect(el.querySelector('h2')?.textContent).toContain('Your save was corrected');
        const rows = [...el.querySelectorAll('[data-testid="save-correction-changes"] tbody tr')].map(row =>
            [...row.querySelectorAll('th, td')].map(cell => cell.textContent?.trim()),
        );
        expect(rows).toEqual([
            ['Money', '-500', '0'],
            ["Pikachu's level", '140', '100'],
            ['mystery.field', '3', '1'],
        ]);
        expect(el.querySelector('[data-testid="save-correction-appeal"]')).toBeNull();
    });

    it('links the appeal when there is one, and closes with OK', async () => {
        const { el, close } = await render({
            clamps: [{ path: 'profile.money', before: -500, after: 0, subject: null }],
            appealUrl: 'https://discord.gg/example',
        });
        expect(el.querySelector('[data-testid="save-correction-appeal"]')?.getAttribute('href')).toBe('https://discord.gg/example');
        el.querySelector<HTMLButtonElement>('[data-testid="save-correction-close"]')?.click();
        expect(close).toHaveBeenCalledTimes(1);
    });

    it('names a bag or storage item in Spanish, and never translates a Pokémon\'s nickname', async () => {
        const { el } = await render(
            {
                clamps: [
                    { path: 'bag.2.qty', before: 500, after: 99, subject: 'Apple' },
                    { path: 'storage.0.qty', before: 500, after: 99, subject: 'Oran Berry' },
                    { path: 'roster.0.level', before: 140, after: 100, subject: 'Apple' },
                ],
                appealUrl: null,
            },
            'es',
        );
        const names = [...el.querySelectorAll('tbody th')].map(cell => cell.textContent?.trim());
        expect(names).toEqual(['Manzana en la bolsa', 'Baya Aranja en el almacén', 'Nivel de Apple']);
    });
});
