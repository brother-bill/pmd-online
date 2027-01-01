import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { TranslationService } from '@singularity/ngx-utils';
import { DungeonActionService } from '../../services/dungeon-action.service';
import { InputDeviceService } from '../../../../core/services/input/input-device.service';
import { BufferedActionIndicatorComponent, bufferedActionPicture } from './buffered-action-indicator.component';
import type { EntityAction } from '../../lib/turn-system/entity-types';
import { enText } from '../../../../../testing/en-pack';
import { FORME_MOVES } from '../../../../../testing/forme-move-cases';
import { DungeonTurnStore } from '../../lib/turn-system/dungeon-turn.store';
import type { DungeonEntitySnapshot } from '../../lib/turn-system/entity-types';
import { createEntityStats } from '../../lib/turn-system/entity-stats-factory';

/**
 * The buffered action on screen (owner, 2026-10-06): what is queued, that it
 * runs when the turn opens, a one-press cancel, and a polite announcement —
 * "queued" when it parks, "cancelled" when the player takes it back, and
 * silence when it simply runs.
 *
 * Every string goes through the real en.json, so a key missing from the
 * pack fails here rather than rendering raw.
 */

const transStub = {
    instant: (key: string, params?: Record<string, unknown>) =>
        enText(key).replace(/\{\{(\w+)\}\}/g, (_m, name: string) => String(params?.[name] ?? '')),
};

/** One form alone; the live region is the ring's. */
function render(form: 'chip' | 'ring' = 'chip') {
    const device = signal<'keyboard' | 'gamepad' | 'touch'>('keyboard');
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
        imports: [BufferedActionIndicatorComponent],
        providers: [
            { provide: TranslationService, useValue: transStub },
            {
                provide: InputDeviceService,
                useValue: {
                    choose: (keyboard: string, gamepad: string, touch = '') =>
                        device() === 'touch' ? touch : device() === 'gamepad' ? gamepad : keyboard,
                },
            },
        ],
    });
    const actions = TestBed.inject(DungeonActionService);
    const fixture = TestBed.createComponent(BufferedActionIndicatorComponent);
    fixture.componentRef.setInput('form', form);
    const host = fixture.nativeElement as HTMLElement;
    const update = () => {
        TestBed.tick();
        fixture.detectChanges();
    };
    update();
    return {
        actions,
        device,
        update,
        host,
        chip: () => host.querySelector<HTMLButtonElement>(form === 'ring' ? 'button.buffer-ring' : 'button.buffer-chip'),
        live: () => host.querySelector<HTMLElement>('[aria-live="polite"]')!,
    };
}

describe('BufferedActionIndicatorComponent', () => {
    it('shows nothing, but keeps its live region in the DOM, while nothing is queued', () => {
        const view = render('ring');
        expect(view.chip()).toBeNull();
        expect(view.live().getAttribute('role')).toBe('status');
        expect(view.live().textContent?.trim()).toBe('');
    });

    it('names the queued move, says when it runs and how to cancel', () => {
        const view = render();
        view.actions.park({ type: 'attack', moveName: 'Thunderbolt' });
        view.update();
        const chip = view.chip()!;
        expect(chip.textContent).toContain('Queued: Thunderbolt');
        expect(chip.textContent).toContain('Runs when your turn opens');
        expect(chip.textContent).toContain('Esc · cancel');
        expect(chip.getAttribute('aria-label')).toBe(
            'Queued: Thunderbolt. It runs when your turn opens. Activate to cancel it.',
        );
        // One voice for the two forms: the ring's.
        expect(view.live()).toBeNull();
    });

    it('announces it politely', () => {
        const view = render('ring');
        view.actions.park({ type: 'attack', moveName: 'Thunderbolt' });
        view.update();
        expect(view.live().textContent?.trim()).toBe(
            'Thunderbolt queued. It runs when your turn opens. Press Escape or B, or tap it, to cancel.',
        );
    });

    it('names an item pick by its registry name, and tells each device its own cancel', () => {
        const view = render();
        view.actions.park({ type: 'useItem', itemKey: 'apple_red' });
        view.update();
        expect(view.chip()!.textContent).toContain('Queued: Use Apple');
        view.device.set('gamepad');
        view.update();
        expect(view.chip()!.textContent).toContain('B · cancel');
        view.device.set('touch');
        view.update();
        expect(view.chip()!.textContent).toContain('Tap to cancel');
    });

    it('a tap cancels it: gone from the slot and the screen, and announced as cancelled', () => {
        const view = render('ring');
        view.actions.park({ type: 'wait' });
        view.update();
        view.chip()!.click();
        view.update();
        expect(view.actions.buffered()).toBeNull();
        expect(view.chip()).toBeNull();
        expect(view.live().textContent?.trim()).toBe('Wait canceled. Your turn is not spent.');
    });

    it('when the prompt takes it, it leaves quietly — the move itself is the news', () => {
        const view = render('ring');
        view.actions.park({ type: 'attack', moveName: 'Tackle' });
        view.update();
        expect(view.actions.takeBuffered()).toEqual({ type: 'attack', moveName: 'Tackle' });
        view.update();
        expect(view.chip()).toBeNull();
        expect(view.live().textContent?.trim()).toBe('');
    });

    it('a cancel the same frame the prompt took it finds nothing, and says nothing', () => {
        const view = render('ring');
        view.actions.park({ type: 'attack', moveName: 'Tackle' });
        view.update();
        const chip = view.chip()!;
        view.actions.takeBuffered();
        chip.click();
        view.update();
        expect(view.actions.cancelled()).toBeNull();
        expect(view.live().textContent?.trim()).toBe('');
    });

    describe('the ring, where the party panel is too narrow for the words (owner 2026-12-29)', () => {
        const picks: readonly EntityAction[] = [
            { type: 'attack', moveName: 'Thunderbolt' },
            { type: 'attack' },
            { type: 'useItem', itemKey: 'oran_berry' },
            { type: 'throwItem', itemKey: 'not-an-item' },
            { type: 'fish' },
            { type: 'megaEvolve' },
            { type: 'wait' },
        ];

        it.each(picks)('never shows text, only one picture in the ring: $type $moveName $itemKey', action => {
            const view = render('ring');
            view.actions.park(action);
            view.update();
            const ring = view.chip()!;
            expect(ring.textContent?.trim()).toBe('');
            expect(ring.querySelectorAll('.picture')).toHaveLength(1);
            expect(ring.querySelectorAll('svg.ring')).toHaveLength(1);
            // What it does not print, its name says.
            expect(ring.getAttribute('aria-label')).toMatch(/^Queued: .+ It runs when your turn opens\. Activate to cancel it\.$/);
            // Nothing else on screen either: the live region is a screen reader's.
            expect(view.host.textContent?.trim()).toBe(view.live().textContent?.trim());
        });

        it('has the whole sentence as its tooltip', () => {
            const view = render('ring');
            view.actions.park({ type: 'attack', moveName: 'Thunderbolt' });
            view.update();
            view.chip()!.dispatchEvent(new Event('mouseenter'));
            view.update();
            expect(document.querySelector('.cdk-overlay-container')?.textContent).toContain(
                'Queued: Thunderbolt. It runs when your turn opens. Activate to cancel it.',
            );
        });

        it('is drawn round the move’s type or the item’s own picture, and a glyph for the rest', () => {
            expect(picks.map(action => bufferedActionPicture(action))).toEqual([
                { kind: 'move', type: 'Electric' },
                { kind: 'glyph', name: 'combat' },
                { kind: 'item', itemId: 'oran_berry' },
                { kind: 'glyph', name: 'bag' },
                { kind: 'glyph', name: 'fish' },
                { kind: 'glyph', name: 'menu' },
                { kind: 'glyph', name: 'menu' },
            ]);
        });

        it.each(FORME_MOVES)('$move queued by $forme is drawn $type, live, and $plain once the item is off', c => {
            const view = render('ring');
            const store = TestBed.inject(DungeonTurnStore);
            const stand = (formeSpecies?: string) => {
                store.syncEntities([{
                    id: 'player', speciesName: c.species, ...(formeSpecies ? { formeSpecies } : {}), pokemonId: '0000',
                    position: { x: 1, y: 1 }, direction: 'down', stats: createEntityStats(c.species, 5),
                    moves: [c.move], moveSlots: [], isPlayer: true, isAlly: false,
                } satisfies DungeonEntitySnapshot]);
                view.update();
            };
            const drawn = () => view.host.querySelector('app-type-icon.picture')!.getAttribute('data-type');
            stand(c.forme);
            view.actions.park({ type: 'attack', moveName: c.move });
            view.update();
            expect(drawn()).toBe(c.type);
            stand();
            expect(drawn()).toBe(c.plain);
        });

        it('a queued Weather Ball is drawn as the sky’s type, and follows the sky while it waits', () => {
            const view = render('ring');
            const store = TestBed.inject(DungeonTurnStore);
            store.syncEntities([{
                id: 'player', speciesName: 'Castform', pokemonId: '0000', position: { x: 1, y: 1 }, direction: 'down',
                stats: createEntityStats('Castform', 5), moves: ['Weather Ball'], moveSlots: [], isPlayer: true, isAlly: false,
            } satisfies DungeonEntitySnapshot]);
            view.actions.park({ type: 'attack', moveName: 'Weather Ball' });
            view.update();
            const drawn = () => view.host.querySelector('app-type-icon.picture')!.getAttribute('data-type');
            expect(drawn()).toBe('Normal');
            store.setWeather('rain', 5);
            view.update();
            expect(drawn()).toBe('Water');
        });

        it('draws the bag when the item’s picture does not load', () => {
            const view = render('ring');
            view.actions.park({ type: 'useItem', itemKey: 'oran_berry' });
            view.update();
            view.host.querySelector('app-item-icon img')!.dispatchEvent(new Event('error'));
            view.update();
            expect(view.host.querySelector('app-item-icon')).toBeNull();
            expect(view.host.querySelector('app-hud-icon.picture')).not.toBeNull();
        });

        it('the panel’s width shows exactly one form, a finger gets 44 px, and reduced motion stops the ring', () => {
            render('ring');
            const css = Array.from(document.querySelectorAll('style'), style => style.textContent ?? '')
                .filter(text => text.includes('.buffer-ring'))
                .join('\n');
            const hides = (query: RegExp, form: string) =>
                expect(css).toMatch(new RegExp(`@container dhud-side ${query.source}\\s*\\{\\s*\\.${form}[^{]*\\{\\s*display:\\s*none`));
            hides(/\(max-width: ?9\.5em\)/, 'buffer-chip');
            hides(/\(min-width: ?9\.501em\)/, 'buffer-ring');
            // Of equal weight, so they have to come after each form's own display.
            expect(css.indexOf('@container')).toBeGreaterThan(css.search(/\.buffer-ring[^{]*\{[^}]*display:\s*grid/));
            expect(css).toMatch(/@media \(pointer: ?coarse\)\s*\{[^}]*--buffer-ring-size:\s*max\(36px, ?calc\(44 \* var\(--ui-real-px/);
            expect(css).toMatch(/@media \(prefers-reduced-motion: ?reduce\)\s*\{[^}]*\.ring[^}]*animation:\s*none/);
            expect(css).toMatch(/data-pmd-motion="?'?reduced[^{]*\.ring[^{]*\{\s*animation:\s*none/);
        });
    });
});
