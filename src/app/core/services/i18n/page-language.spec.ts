import { importProvidersFrom } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { PAGE_LANGUAGE, providePageLanguage } from './page-language';

describe('PAGE_LANGUAGE', () => {
    afterEach(() => TestBed.resetTestingModule());

    it('is English where nothing provides it', () => {
        expect(TestBed.inject(PAGE_LANGUAGE)()).toBe('en');
    });

    it('starts at the language in use and follows every switch', () => {
        TestBed.configureTestingModule({
            providers: [importProvidersFrom(TranslateModule.forRoot()), providePageLanguage()],
        });
        const translate = TestBed.inject(TranslateService);
        translate.use('es');
        const language = TestBed.inject(PAGE_LANGUAGE);
        expect(language()).toBe('es');
        translate.use('ja');
        expect(language()).toBe('ja');
    });
});
