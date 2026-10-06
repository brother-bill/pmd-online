import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { TranslationService } from '@singularity/ngx-utils';
import { DungeonActionService } from '../../../../core/services/dungeon-action/dungeon-action.service';
import { InputDeviceService } from '../../../../core/services/input/input-device.service';
import { BufferedActionIndicatorComponent } from './buffered-action-indicator.component';

/**
 * The buffered action on screen (owner, 2026-10-06): what is queued, that it
 * runs when the turn opens, a one-press cancel, and a polite announcement —
 * "queued" when it parks, "cancelled" when the player takes it back, and
 * silence when it simply runs.
 *
 * Every string goes through the real en.json, so a key missing from the
 * pack fails here rather than rendering raw.
 */

const PACK_DIR = ['public/i18n', 'apps/pmd-online/public/i18n']
    .map(path => join(process.cwd(), path))
    .find(existsSync)!;
const EN = JSON.parse(readFileSync(join(PACK_DIR, 'en.json'), 'utf-8')) as Record<string, unknown>;

function lookup(key: string): unknown {
    let node: unknown = EN;
    for (const part of key.split('.')) node = (node as Record<string, unknown> | undefined)?.[part];
    return node;
}

const transStub = {
    instant: (key: string, params?: Record<string, unknown>) => {
        const text = lookup(key);
        if (typeof text !== 'string') throw new Error(`missing en.json key: ${key}`);
        return text.replace(/\{\{(\w+)\}\}/g, (_m, name: string) => String(params?.[name] ?? ''));
    },
};

function render() {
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
        chip: () => host.querySelector<HTMLButtonElement>('button.buffer-chip'),
        live: () => host.querySelector<HTMLElement>('[aria-live="polite"]')!,
    };
}

describe('BufferedActionIndicatorComponent', () => {
    it('shows nothing, but keeps its live region in the DOM, while nothing is queued', () => {
        const view = render();
        expect(view.chip()).toBeNull();
        expect(view.live().getAttribute('role')).toBe('status');
        expect(view.live().textContent?.trim()).toBe('');
    });

    it('names the queued move, says when it runs and how to cancel, and announces it politely', () => {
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
        const view = render();
        view.actions.park({ type: 'wait' });
        view.update();
        view.chip()!.click();
        view.update();
        expect(view.actions.buffered()).toBeNull();
        expect(view.chip()).toBeNull();
        expect(view.live().textContent?.trim()).toBe('Wait cancelled. Your turn is not spent.');
    });

    it('when the prompt takes it, it leaves quietly — the move itself is the news', () => {
        const view = render();
        view.actions.park({ type: 'attack', moveName: 'Tackle' });
        view.update();
        expect(view.actions.takeBuffered()).toEqual({ type: 'attack', moveName: 'Tackle' });
        view.update();
        expect(view.chip()).toBeNull();
        expect(view.live().textContent?.trim()).toBe('');
    });

    it('a cancel the same frame the prompt took it finds nothing, and says nothing', () => {
        const view = render();
        view.actions.park({ type: 'attack', moveName: 'Tackle' });
        view.update();
        const chip = view.chip()!;
        view.actions.takeBuffered();
        chip.click();
        view.update();
        expect(view.actions.cancelled()).toBeNull();
        expect(view.live().textContent?.trim()).toBe('');
    });
});
