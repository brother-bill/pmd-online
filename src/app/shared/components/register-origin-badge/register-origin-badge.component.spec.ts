import { TestBed } from '@angular/core/testing';
import { TranslationService } from '@singularity/ngx-utils';
import { RegisterOriginBadgeComponent } from './register-origin-badge.component';

describe('RegisterOriginBadgeComponent', () => {
    function render(origin: string | null) {
        TestBed.configureTestingModule({
            imports: [RegisterOriginBadgeComponent],
            providers: [{ provide: TranslationService, useValue: { instant: (key: string) => `t:${key}` } }],
        });
        const fixture = TestBed.createComponent(RegisterOriginBadgeComponent);
        fixture.componentRef.setInput('origin', origin);
        fixture.detectChanges();
        return fixture.nativeElement as HTMLElement;
    }

    afterEach(() => TestBed.resetTestingModule());

    it('says where a Pokémon from another game came from in words, the icon beside them decoration', () => {
        const host = render('minecraft');
        expect(host.querySelector('.origin-label')!.textContent!.trim()).toBe('t:story.register.mark.minecraft');
        expect(host.querySelector('.origin-badge')!.getAttribute('data-origin')).toBe('minecraft');
        expect(host.querySelector('lib-icon')!.getAttribute('aria-hidden')).toBe('true');
        expect(host.textContent!.trim()).toBe('t:story.register.mark.minecraft');
    });

    it('says "From Twitch" for brobot', () => {
        expect(render('brobot').textContent!.trim()).toBe('t:story.register.mark.brobot');
    });

    it.each(['starter', 'raid', 'recruit', 'quiz', null])('draws nothing for %s', origin => {
        const host = render(origin);
        expect(host.querySelector('.origin-badge')).toBeNull();
        expect(host.textContent!.trim()).toBe('');
    });
});
