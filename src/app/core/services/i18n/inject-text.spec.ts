import { computed } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { TranslationService } from '@singularity/ngx-utils';
import { switchablePack } from '../../../../testing/switchable-pack';
import { injectText } from './inject-text';

describe('injectText', () => {
    it('looks a key up with its params, on every call', () => {
        const instant = vi.fn((key: string, params?: object) => `${key} ${JSON.stringify(params)}`);
        TestBed.configureTestingModule({ providers: [{ provide: TranslationService, useValue: { instant } }] });
        const t = TestBed.runInInjectionContext(() => injectText());

        expect(instant).not.toHaveBeenCalled();
        expect(t('story.x', { count: 2 })).toBe('story.x {"count":2}');
        instant.mockReturnValue('otra');
        expect(t('story.x')).toBe('otra');
    });

    it('gives the key itself for a key that names a group', () => {
        TestBed.configureTestingModule({
            providers: [{ provide: TranslationService, useValue: { instant: () => ({ a: 'one', b: 'two' }) } }],
        });
        expect(TestBed.runInInjectionContext(() => injectText())('story.group')).toBe('story.group');
    });

    it('runs a computed again on a language switch only when live', () => {
        const pack = switchablePack('en');
        TestBed.configureTestingModule({ providers: pack.providers });
        const key = 'story.bag.sort.label';
        const [still, live] = TestBed.runInInjectionContext(() => [injectText(), injectText({ live: true })]);
        const stillText = computed(() => still(key));
        const liveText = computed(() => live(key));
        const english = pack.instant(key);
        expect([stillText(), liveText()]).toEqual([english, english]);

        pack.language.set('es');
        const spanish = pack.instant(key);
        expect(spanish).not.toBe(english);
        expect([stillText(), liveText()]).toEqual([english, spanish]);
        // A plain call has the new language either way.
        expect(still(key)).toBe(spanish);
    });
});
