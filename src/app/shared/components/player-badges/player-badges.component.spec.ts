import { TestBed } from '@angular/core/testing';
import { TranslationService } from '@singularity/ngx-utils';
import { playerBadgesOf } from '../../lib/player-badges/player-badges';
import { PlayerBadgesComponent } from './player-badges.component';

/**
 * The badges strip (#6137): words for every badge, an info button named
 * "Badge: <name>" whose description says what the badge means, and inside
 * another control, words alone with nothing focusable.
 */

const NAMES: Record<string, string> = {
    'story.player-card.badges.label': 'Badges',
    'story.player-card.badges.sos-rescuer.name': 'SOS Rescuer',
    'story.player-card.badges.sos-rescuer.about': "Answers other players' SOS rescue requests.",
    'story.player-card.badges.helper.name': 'Helper',
    'story.player-card.badges.helper.about': 'Helps newer players find their way.',
    'story.player-card.badges.playtester.name': 'Playtester',
    'story.player-card.badges.playtester.about': 'Tries new parts of the game before they ship.',
};

async function render(badges: readonly unknown[] | undefined, inline = false) {
    await TestBed.configureTestingModule({
        imports: [PlayerBadgesComponent],
        providers: [
            {
                provide: TranslationService,
                useValue: {
                    instant: (key: string, params?: Record<string, string>) =>
                        key === 'story.player-card.badges.badge' ? `Badge: ${params?.['name']}` : NAMES[key] ?? key,
                },
            },
        ],
    }).compileComponents();
    const fixture = TestBed.createComponent(PlayerBadgesComponent);
    fixture.componentRef.setInput('badges', playerBadgesOf(badges));
    fixture.componentRef.setInput('inline', inline);
    fixture.detectChanges();
    await fixture.whenStable();
    document.body.appendChild(fixture.nativeElement as HTMLElement);
    return fixture.nativeElement as HTMLElement;
}

describe('PlayerBadgesComponent', () => {
    afterEach(() => {
        TestBed.resetTestingModule();
        document.body.innerHTML = '';
    });

    it('draws nothing, and is hidden, with no badges (an api-time without them)', async () => {
        const host = await render(undefined);
        expect(host.hidden).toBe(true);
        expect(host.querySelector('.player-badge')).toBeNull();
    });

    it('draws nothing for ids this build does not know', async () => {
        const host = await render(['founder', 'event-2027']);
        expect(host.hidden).toBe(true);
        expect(host.querySelector('.player-badge')).toBeNull();
    });

    describe('on its own', () => {
        it('is a list named "Badges", one item a badge, in order', async () => {
            const host = await render(['sos-rescuer', 'founder', 'playtester']);
            const list = host.querySelector('ul.player-badges')!;
            expect(list.getAttribute('aria-label')).toBe('Badges');
            const items = Array.from(list.querySelectorAll('li.player-badge'));
            expect(items.map(item => item.getAttribute('data-badge'))).toEqual(['sos-rescuer', 'playtester']);
        });

        it('says each badge in words beside a decorative icon, not by color alone', async () => {
            const host = await render(['sos-rescuer', 'helper', 'playtester']);
            for (const item of Array.from(host.querySelectorAll('li.player-badge'))) {
                expect(item.querySelector('.player-badge-name')!.textContent!.trim()).not.toBe('');
                expect(item.querySelector('lib-icon')!.getAttribute('aria-hidden')).toBe('true');
            }
            const names = Array.from(host.querySelectorAll('.player-badge-name')).map(name => name.textContent!.trim());
            expect(names).toEqual(['SOS Rescuer', 'Helper', 'Playtester']);
        });

        it('gives each badge an info button named "Badge: <name>", described by what it means', async () => {
            const host = await render(['sos-rescuer', 'playtester']);
            const triggers = Array.from(host.querySelectorAll<HTMLButtonElement>('.lib-info-tip__trigger'));
            expect(triggers.map(button => button.getAttribute('aria-label'))).toEqual(['Badge: SOS Rescuer', 'Badge: Playtester']);
            const descriptions = triggers.map(button => document.getElementById(button.getAttribute('aria-describedby')!)!.textContent!.trim());
            expect(descriptions).toEqual([NAMES['story.player-card.badges.sos-rescuer.about'], NAMES['story.player-card.badges.playtester.about']]);
            // A real button: Tab and the pad reach it, so the description does too.
            for (const button of triggers) expect(button.tabIndex).toBe(0);
        });

        it('opens the description when the info button takes focus', async () => {
            const host = await render(['helper']);
            const trigger = host.querySelector<HTMLButtonElement>('.lib-info-tip__trigger')!;
            trigger.focus();
            TestBed.tick();
            expect(trigger.getAttribute('aria-expanded')).toBe('true');
            expect(document.getElementById(trigger.getAttribute('aria-describedby')!)!.hidden).toBe(false);
        });
    });

    describe('inline, inside another control', () => {
        it('is words only: nothing focusable, no list', async () => {
            const host = await render(['helper', 'playtester'], true);
            expect(host.querySelector('ul, li, button, [tabindex]')).toBeNull();
            expect(Array.from(host.querySelectorAll('.player-badge')).map(badge => badge.getAttribute('data-badge'))).toEqual(['helper', 'playtester']);
        });

        it('speaks each as "Badge: <name>" in the control\'s own name', async () => {
            const host = await render(['sos-rescuer'], true);
            const badge = host.querySelector('.player-badge')!;
            expect(badge.querySelector('.player-badge-name')!.getAttribute('aria-hidden')).toBe('true');
            expect(badge.querySelector('.sr-only')!.textContent!.trim()).toBe('Badge: SOS Rescuer');
        });
    });
});
