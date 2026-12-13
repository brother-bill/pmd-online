import { describe, expect, it } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { EN_PACK } from '../../../../../../testing/en-pack';
import { OnlineBanDialogComponent, type OnlineBanDialogData } from './online-ban-dialog.component';

/** A ban met at the online-play gate: until when, that offline play goes on, and the appeal link. */

async function render(data: OnlineBanDialogData) {
    const close = vi.fn();
    TestBed.resetTestingModule();
    await TestBed.configureTestingModule({
        imports: [OnlineBanDialogComponent, TranslateModule.forRoot()],
        providers: [
            { provide: DialogRef, useValue: { close, config: {} } },
            { provide: DIALOG_DATA, useValue: data },
        ],
    }).compileComponents();
    const translate = TestBed.inject(TranslateService);
    translate.setTranslation('en', EN_PACK as Record<string, string>);
    translate.use('en');
    const fixture = TestBed.createComponent(OnlineBanDialogComponent);
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;
    return { el, close, until: () => el.querySelector('[data-testid="online-ban-until"]')?.textContent?.trim() ?? '' };
}

describe('OnlineBanDialogComponent', () => {
    it('says until when, and that offline play goes on', async () => {
        const { el, until } = await render({ until: '2026-12-20T15:00:00.000Z', known: true, appealUrl: null });
        expect(el.querySelector('h2.title')?.textContent).toContain('Online play is closed for this account');
        expect(until()).toMatch(/^This lasts until .*2026.*\.$/);
        expect(el.textContent).toContain('You can still play offline.');
    });

    it('says a ban with no end does not end, and admits details it could not read', async () => {
        expect((await render({ until: null, known: true, appealUrl: null })).until()).toBe('This does not end on its own.');
        expect((await render({ until: null, known: false, appealUrl: null })).until()).toBe(
            'The details could not be loaded right now.',
        );
    });

    it('links the appeal page in a new tab, saying so in its name, only when there is one', async () => {
        const withAppeal = await render({ until: null, known: true, appealUrl: 'https://pmd-online.com/appeal' });
        const link = withAppeal.el.querySelector<HTMLAnchorElement>('[data-testid="online-ban-appeal"]');
        expect(link?.getAttribute('href')).toBe('https://pmd-online.com/appeal');
        expect(link?.target).toBe('_blank');
        expect(link?.rel).toContain('noopener');
        expect(link?.textContent?.replace(/\s+/g, ' ').trim()).toBe('Appeal this decision (opens in a new tab)');

        const without = await render({ until: null, known: true, appealUrl: null });
        expect(without.el.querySelector('[data-testid="online-ban-appeal"]')).toBeNull();
    });

    it('closes on Close', async () => {
        const { el, close } = await render({ until: null, known: true, appealUrl: null });
        el.querySelector<HTMLButtonElement>('[data-testid="online-ban-close"]')!.click();
        expect(close).toHaveBeenCalledTimes(1);
    });
});
