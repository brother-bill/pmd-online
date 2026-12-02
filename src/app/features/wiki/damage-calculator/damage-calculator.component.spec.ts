import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { TranslateService } from '@ngx-translate/core';
import { TranslationService } from '@singularity/ngx-utils';
import { Subject } from 'rxjs';
import { onTestFinished } from 'vitest';

import { enTranslation } from '../../../../testing/fakes/translation';
import { DamageCalculatorComponent } from './damage-calculator.component';
import { calculateMatchup, defaultInputs, matchupFragment, type CalcInputs } from './damage-calculator';

const text = (node: Element | null | undefined) => (node?.textContent ?? '').replace(/\s+/g, ' ').trim();

async function render(hash = ''): Promise<ComponentFixture<DamageCalculatorComponent>> {
    history.replaceState(null, '', `/wiki${hash}`);
    onTestFinished(() => history.replaceState(null, '', '/'));
    await TestBed.configureTestingModule({
        imports: [DamageCalculatorComponent],
        providers: [
            { provide: TranslationService, useValue: enTranslation() },
            { provide: TranslateService, useValue: { onLangChange: new Subject() } },
        ],
    }).compileComponents();
    const fixture = TestBed.createComponent(DamageCalculatorComponent);
    fixture.detectChanges();
    await settle(fixture);
    return fixture;
}

/** The attacker's moveset load, then a render. */
async function settle(fixture: ComponentFixture<DamageCalculatorComponent>): Promise<void> {
    await fixture.whenStable();
    await fixture.componentInstance.movesLoaded;
    fixture.detectChanges();
    await fixture.whenStable();
}

const el = (fixture: ComponentFixture<DamageCalculatorComponent>) => fixture.nativeElement as HTMLElement;
const calc = (fixture: ComponentFixture<DamageCalculatorComponent>, name: string) =>
    el(fixture).querySelector<HTMLElement>(`[data-calc="${name}"]`);

function pick(fixture: ComponentFixture<DamageCalculatorComponent>, name: string, value: string): void {
    const select = calc(fixture, name) as HTMLSelectElement;
    select.value = value;
    select.dispatchEvent(new Event('change'));
    fixture.detectChanges();
}

function rangeText(inputs: CalcInputs): string {
    const [min, max] = calculateMatchup(inputs).range;
    return min === max ? `${min} damage per hit` : `${min} to ${max} damage per hit`;
}

describe('DamageCalculatorComponent', () => {
    it('opens on a new player’s first floor: the damage, the hits and every step', async () => {
        const fixture = await render();
        const inputs = defaultInputs();
        expect(text(calc(fixture, 'range'))).toBe(rangeText(inputs));
        const hits = calculateMatchup(inputs).hitsToDefeat!;
        expect(text(calc(fixture, 'hits'))).toContain(hits[0] === hits[1] ? `${hits[0]}.` : `${hits[0]} to ${hits[1]}`);
        const steps = [...el(fixture).querySelectorAll('[data-calc="steps"] li')].map(text);
        expect(steps[0]).toBe('Move power: Thunder Shock has 40.');
        expect(steps.some(line => line.startsWith('Level term: 5 × 2 ÷ 5 + 2'))).toBe(true);
        expect(steps.some(line => line.startsWith('Same-type bonus: Thunder Shock is Electric'))).toBe(true);
        expect(steps.some(line => line.startsWith('Type matchup: Electric against Water / Flying is ×1.96'))).toBe(true);
        expect(steps.at(-1)).toMatch(/^Random spread: /);
        expect(calc(fixture, 'share')?.getAttribute('href')).toBe(`/wiki#${matchupFragment(inputs)}`);
        expect((calc(fixture, 'attacker-species') as HTMLSelectElement).value).toBe('Pikachu');
        expect((calc(fixture, 'defender-species') as HTMLSelectElement).value).toBe('Wingull');
        expect((calc(fixture, 'move') as HTMLSelectElement).value).toBe('Thunder Shock');
    });

    it('opens the matchup a link carries, and follows a new one', async () => {
        const linked = defaultInputs();
        linked.defender = { ...linked.defender, species: 'Geodude', ability: 'Rock Head', level: 7 };
        const fixture = await render(`#${matchupFragment(linked)}`);
        expect((calc(fixture, 'defender-species') as HTMLSelectElement).value).toBe('Geodude');
        expect(text(calc(fixture, 'range'))).toBe(rangeText(linked));

        const next = { ...linked, critical: true };
        history.replaceState(null, '', `/wiki#${matchupFragment(next)}`);
        window.dispatchEvent(new HashChangeEvent('hashchange'));
        fixture.detectChanges();
        expect((calc(fixture, 'critical') as HTMLInputElement).checked).toBe(true);
        expect(text(calc(fixture, 'range'))).toBe(rangeText(next));
    });

    it('recomputes on every change, and a new attacker brings its own first move', async () => {
        const fixture = await render();
        pick(fixture, 'attacker-species', 'Charmander');
        await settle(fixture);
        const move = (calc(fixture, 'move') as HTMLSelectElement).value;
        expect(move).not.toBe('Thunder Shock');
        expect(calc(fixture, 'move')?.querySelector('optgroup')?.getAttribute('label')).toBe('Knows at this level');
        const now = { ...defaultInputs(), move };
        now.attacker = { ...now.attacker, species: 'Charmander', ability: 'Blaze' };
        expect(text(calc(fixture, 'range'))).toBe(rangeText(now));
        expect(calc(fixture, 'share')?.getAttribute('href')).toBe(`/wiki#${matchupFragment(now)}`);

        pick(fixture, 'weather', 'sunny');
        expect(text(calc(fixture, 'range'))).toBe(rangeText({ ...now, weather: 'sunny' }));
    });

    it('swaps sides: the foe swings, and the enemy steps show', async () => {
        const fixture = await render();
        calc(fixture, 'swap')!.click();
        await settle(fixture);
        expect((calc(fixture, 'attacker-species') as HTMLSelectElement).value).toBe('Wingull');
        const steps = [...el(fixture).querySelectorAll('[data-calc="steps"] li')].map(text);
        expect(steps.some(line => line.startsWith('The attacker is not on your team'))).toBe(true);
        expect(steps.some(line => line.startsWith('An enemy hitting your team'))).toBe(true);
    });

    it('builds its controls from the shared primitives, each one named', async () => {
        const fixture = await render();
        const root = el(fixture);
        for (const button of root.querySelectorAll('button')) {
            expect(button.closest('lib-game-stepper') || button.hasAttribute('libgamebtn')).toBeTruthy();
        }
        for (const field of root.querySelectorAll('select, input[type="checkbox"], input[type="radio"]')) {
            expect(text(field.closest('label')), field.outerHTML.slice(0, 80)).not.toBe('');
        }
        expect(root.querySelectorAll('lib-game-stepper').length).toBe(4);
        expect(root.querySelectorAll('[role="radiogroup"]').length).toBe(2);
    });
});
