import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApplicationRef } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { HttpClient } from '@angular/common/http';
import { LibGamepadButton, LibGamepadService } from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';

import { DialogService } from '../../../../../core/services/dialog/dialog.service';
import { PortraitLoaderService } from '../../../../../shared/lib/portraits/portrait-loader.service';
import type { PortraitManifest, PortraitVariant } from '../../../../../shared/lib/portraits/portrait-manifest';
import { PARTNER_CANDIDATES } from '../../../config/partner-registry';
import {
    PartnerSelectDialogComponent,
    type PartnerSelectData,
} from './partner-select-dialog.component';
import { enText } from '../../../../../../testing/en-pack';
import { HELD_CONFIRMS } from '../../../../../../testing/held-confirm';

/**
 * The partner pick is the FIRST choice a new player makes, so it is opened
 * here through the REAL `DialogService` and a real `LibGamepadService`: the
 * keyboard's arrows and the d-pad both reach the cards through the dialog
 * layer (the pad is forwarded to the grid AS those arrow keys), and a spec
 * that dispatched keys straight at the grid would pass while the pad path
 * was broken. Rendered against the real en.json, so every string the
 * dialog shows is proved to be a key with an English row.
 */

function lookup(key: string, params?: Record<string, unknown>): string {
    return enText(key).replace(/\{\{(\w+)\}\}/g, (_m, name: string) =>
        String(params?.[name] ?? `{{${name}}}`),
    );
}

/** Any HTTP here is the portrait loader escaping its stub — make it loud. */
const explodingHttp = {
    get: () => {
        throw new Error('the partner pick must not reach the network in a spec');
    },
};

/**
 * jsdom reports `offsetParent` as null for every element, and the dialog
 * layer's walk filters its focus ring by exactly that — left alone, the
 * pad's first press would find no control to land on and the pad path
 * would fail for jsdom's reason rather than the dialog's.
 */
function makeElementsVisible(): () => void {
    const descriptor = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'offsetParent');
    Object.defineProperty(HTMLElement.prototype, 'offsetParent', {
        configurable: true,
        get(this: HTMLElement) {
            return this.parentElement;
        },
    });
    return () => {
        if (descriptor) Object.defineProperty(HTMLElement.prototype, 'offsetParent', descriptor);
        else delete (HTMLElement.prototype as unknown as Record<string, unknown>)['offsetParent'];
    };
}

const STARTER = 'Pikachu';
/** What the grid should offer, in order: the registry minus the starter. */
const OFFERED = PARTNER_CANDIDATES.filter(s => s !== STARTER);

describe('PartnerSelectDialogComponent', () => {
    let service: DialogService;
    let closed: string | undefined | 'pending';
    let restoreVisibility: () => void;

    function tick(): void {
        TestBed.inject(ApplicationRef).tick();
    }

    function pane(): HTMLElement {
        const element = document.querySelector<HTMLElement>('cdk-dialog-container');
        expect(element).not.toBeNull();
        return element!;
    }

    function grid(): HTMLElement {
        return pane().querySelector<HTMLElement>('.grid')!;
    }

    function cards(): HTMLButtonElement[] {
        return [...pane().querySelectorAll<HTMLButtonElement>('.grid .card')];
    }

    function confirmButton(): HTMLButtonElement {
        return pane().querySelector<HTMLButtonElement>('button.confirm')!;
    }

    function active(): HTMLElement | null {
        return document.activeElement as HTMLElement | null;
    }

    function nameOf(element: Element | null): string {
        return element?.querySelector('.card-name')?.textContent?.trim() ?? '';
    }

    /** A key as the browser delivers it: to whatever holds focus. */
    function press(key: string): KeyboardEvent {
        const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true });
        (active() ?? document.body).dispatchEvent(event);
        tick();
        return event;
    }

    /**
     * Enter on a focused <button> is the browser's own click, which jsdom
     * does not synthesise. So: deliver the keydown for real, and if nobody
     * cancelled it, perform the activation the browser would have.
     */
    function pressEnter(): void {
        const target = active();
        const event = press('Enter');
        if (!event.defaultPrevented) target?.click();
        tick();
    }

    /** One full press and release of a pad button. */
    function tap(button: Parameters<LibGamepadService['setVirtualButton']>[0]): void {
        const pad = TestBed.inject(LibGamepadService);
        pad.setVirtualButton(button, true);
        pad.setVirtualButton(button, false);
        tick();
    }

    function open(excludeSpecies = STARTER): void {
        closed = 'pending';
        const ref = service.open<PartnerSelectDialogComponent, PartnerSelectData, string>(
            PartnerSelectDialogComponent,
            { data: { excludeSpecies }, disableClose: true },
        );
        ref.closed.subscribe(value => {
            closed = value;
        });
        tick();
    }

    beforeEach(() => {
        TestBed.configureTestingModule({
            providers: [
                {
                    provide: TranslationService,
                    useValue: { instant: lookup },
                },
                { provide: HttpClient, useValue: explodingHttp },
                {
                    provide: PortraitLoaderService,
                    // No art: every card keeps its placeholder, which is the
                    // degraded path a failed CDN fetch takes too.
                    useValue: { getManifest: async () => null },
                },
            ],
        });
        service = TestBed.inject(DialogService);
        restoreVisibility = makeElementsVisible();
    });

    afterEach(() => {
        service.closeAll();
        document.querySelectorAll('.cdk-overlay-container').forEach(node => node.remove());
        restoreVisibility();
    });

    describe('keyboard', () => {
        it('picks and confirms a partner with the arrow keys and Enter', () => {
            open();
            // The grid is ONE tab stop; Tab lands on it.
            const stops = grid().querySelectorAll('[tabindex="0"]');
            expect(stops).toHaveLength(1);
            (stops[0] as HTMLElement).focus();
            tick();
            expect(nameOf(active())).toBe(OFFERED[0]);

            // Right walks the row, Down moves a whole row — two dimensions,
            // which is the move the old listbox's one-dimensional walk
            // could not make.
            press('ArrowRight');
            expect(nameOf(active())).toBe(OFFERED[1]);
            const columns = grid().querySelector('[role="row"]')!.querySelectorAll(
                '[role="gridcell"]',
            ).length;
            press('ArrowDown');
            const pick = OFFERED[1 + columns];
            expect(nameOf(active())).toBe(pick);

            // Enter chooses the card and hands focus to the confirm button,
            // which reads the choice back before it is made.
            pressEnter();
            expect(closed).toBe('pending');
            expect(active()).toBe(confirmButton());
            expect(confirmButton().textContent?.trim()).toBe(
                lookup('story.partner_select.confirm', { name: pick }),
            );
            const chosen = cards().find(card => nameOf(card) === pick)!;
            expect(chosen.getAttribute('aria-pressed')).toBe('true');

            // Enter again confirms, with the same result the quiz reads.
            pressEnter();
            expect(closed).toBe(pick);
        });

        it('turns the page off the last card, and never offers the starter', () => {
            open();
            const seen: string[] = [];
            (grid().querySelector('[tabindex="0"]') as HTMLElement).focus();
            tick();
            // Walk every card in reading order with Right alone: it crosses
            // row ends AND page ends, so the whole candidate list is
            // reachable from the keyboard without a pointer or a Tab.
            for (let i = 0; i < OFFERED.length; i++) {
                seen.push(nameOf(active()));
                if (i < OFFERED.length - 1) press('ArrowRight');
            }
            expect(seen).toEqual(OFFERED);
            expect(seen).not.toContain(STARTER);
        });

        it('keeps the prompt reachable before a pick, and sends the player back', () => {
            open();
            const prompt = confirmButton();
            expect(prompt.textContent?.trim()).toBe(lookup('story.partner_select.prompt'));
            // Not [disabled]: a disabled button drops out of the walk, and
            // the prompt is where a pad player learns what to do.
            expect(prompt.disabled).toBe(false);
            expect(prompt.getAttribute('aria-disabled')).toBe('true');

            prompt.focus();
            pressEnter();
            expect(closed).toBe('pending');
            expect(grid().contains(active())).toBe(true);
        });
    });

    describe('gamepad', () => {
        it('picks and confirms a partner with the d-pad and A', () => {
            open();
            // The first press walks focus INTO the dialog, onto the grid's
            // single stop — no Tab on a controller.
            tap(LibGamepadButton.DPAD_DOWN);
            expect(nameOf(active())).toBe(OFFERED[0]);

            // Inside the grid the d-pad is forwarded as arrow keys.
            tap(LibGamepadButton.DPAD_RIGHT);
            tap(LibGamepadButton.DPAD_RIGHT);
            expect(nameOf(active())).toBe(OFFERED[2]);

            tap(LibGamepadButton.A);
            expect(closed).toBe('pending');
            expect(active()).toBe(confirmButton());

            tap(LibGamepadButton.A);
            expect(closed).toBe(OFFERED[2]);
        });
    });

    /** The pick is permanent, so one long press must not be both steps. */
    describe('a held press', () => {
        beforeEach(() => {
            vi.useFakeTimers();
        });

        afterEach(() => {
            vi.useRealTimers();
        });

        for (const press of HELD_CONFIRMS) {
            it(`${press.name} on a card stops at "Team up with", and a press of its own confirms`, async () => {
                open();
                cards()[0].focus();

                await press.hold();
                expect(active()).toBe(confirmButton());
                expect(closed).toBe('pending');
                await press.letGo();

                await press.hold();
                expect(closed).toBe(OFFERED[0]);
                await press.letGo();
            });

            it(`${press.name} on the prompt goes back to the cards and chooses none`, async () => {
                open();
                confirmButton().focus();

                await press.hold();
                expect(cards()).toContain(active());
                expect(cards().some(card => card.getAttribute('aria-pressed') === 'true')).toBe(false);
                await press.letGo();
            });
        }
    });

    describe('Chespin (owner 2026-12-22)', () => {
        /** The first `count` names, walked with Right alone: the grid pages, so the DOM holds only some. */
        function walk(count: number): string[] {
            (grid().querySelector('[tabindex="0"]') as HTMLElement).focus();
            tick();
            const seen = [nameOf(active())];
            while (seen.length < count) {
                press('ArrowRight');
                seen.push(nameOf(active()));
            }
            return seen;
        }

        it('is offered with its own portrait', async () => {
            Object.assign(TestBed.inject(PortraitLoaderService), {
                getManifest: async (id: string): Promise<PortraitManifest> => ({
                    id,
                    default_variant: '0000',
                    variants: { '0000': { id: '0000', path: '0000', traits: ['Normal'] } },
                }),
                preloadTraits: async () => undefined,
                buildImageUrl: (id: string, variant: PortraitVariant, trait: string) =>
                    `https://cdn.test/portraits/${id}/${variant.path}/${trait}.png`,
            });
            open();
            expect(walk(OFFERED.indexOf('Chespin') + 1).at(-1)).toBe('Chespin');
            await vi.waitFor(() => {
                tick();
                expect(active()?.querySelector('app-pokemon-icon img')?.getAttribute('src')).toBe(
                    'https://cdn.test/portraits/0650/0000/Normal.png',
                );
            });
        });

        it('is left out when the hero is Chespin', () => {
            open('Chespin');
            const others = PARTNER_CANDIDATES.filter(species => species !== 'Chespin');
            expect(others).toHaveLength(PARTNER_CANDIDATES.length - 1);
            expect(walk(others.length)).toEqual(others);
            // Right on the last card has nowhere left to go inside the list.
            press('ArrowRight');
            expect(nameOf(active())).not.toBe('Chespin');
        });
    });

    describe('accessibility', () => {
        it('names the dialog and the grid from the language pack', () => {
            open();
            expect(pane().getAttribute('aria-label')).toBe(lookup('story.partner_select.title'));
            expect(grid().getAttribute('role')).toBe('grid');
            expect(grid().getAttribute('aria-label')).toBe(
                lookup('story.partner_select.candidates'),
            );
            expect(pane().textContent).toContain(lookup('story.partner_select.subtitle'));
        });

        it('names each card by its species and marks the cursor card', () => {
            open();
            const first = cards()[0];
            expect(first.textContent?.replace(/\?/g, '').trim()).toBe(OFFERED[0]);
            expect(first.getAttribute('aria-pressed')).toBe('false');
            first.focus();
            tick();
            expect(first.classList.contains('pmd-cursor-active')).toBe(true);
        });

        it('draws each face with the shared icon, hidden from the card’s name', () => {
            open();
            // doc 29 §6f: every Pokémon face is app-pokemon-icon. With no
            // art it draws its own "?", and no level, since none is given.
            const face = cards()[0].querySelector('app-pokemon-icon')!;
            expect(face).not.toBeNull();
            expect(face.getAttribute('aria-hidden')).toBe('true');
            expect(face.querySelector('.placeholder')?.textContent?.trim()).toBe('?');
            expect(face.querySelector('.level')).toBeNull();
        });
    });
});
