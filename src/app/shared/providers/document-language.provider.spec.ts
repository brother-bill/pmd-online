import { afterEach, describe, expect, it } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { importProvidersFrom } from '@angular/core';
import { provideDocumentLanguage } from './document-language.provider';

/**
 * `<html lang>` follows the active pack. The dialog heading's fallback-face
 * line box (styles.scss, UI_FALLBACK_LINE_HEIGHT) is keyed on `:lang()`, so
 * a switch the document never hears about is a halved kana title as well as
 * a page announced in the wrong language.
 */
describe('provideDocumentLanguage', () => {
    afterEach(() => {
        TestBed.resetTestingModule();
        document.documentElement.lang = 'en';
    });

    function boot() {
        TestBed.configureTestingModule({
            providers: [importProvidersFrom(TranslateModule.forRoot()), provideDocumentLanguage()],
        });
        return TestBed.inject(TranslateService);
    }

    it('sets the document language on every switch', () => {
        const translate = boot();
        translate.use('ja');
        expect(document.documentElement.lang).toBe('ja');
        translate.use('es');
        expect(document.documentElement.lang).toBe('es');
        translate.use('en');
        expect(document.documentElement.lang).toBe('en');
    });

    it('stops listening when the injector is destroyed', () => {
        const translate = boot();
        translate.use('ja');
        TestBed.resetTestingModule();
        translate.use('es');
        expect(document.documentElement.lang).toBe('ja');
    });
});
