import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { Component, inject } from '@angular/core';
import { DeferBlockBehavior, TestBed } from '@angular/core/testing';
import { DialogRef } from '@angular/cdk/dialog';
import { TranslationService } from '@singularity/ngx-utils';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

import { Cafe3dOverlayComponent } from './cafe-3d-overlay.component';
import { Cafe3dOverlayService } from '../../../../core/services/restaurant/cafe-3d-overlay.service';
import { PondOverlayService } from '../../../../core/services/fishing/pond-overlay.service';
import { DialogService, type DialogInputClaim } from '../../../../core/services/dialog/dialog.service';
import { FullViewPanels } from '../full-view/full-view-panels';
import { skipDeferredMetadata } from '../../../../../testing/deferred-metadata';

/**
 * Spinda's Café in 3D, full view (owner playtest 2026-09-27: "the entire 3D
 * game is in a dialog again"). These pin the surface — its name, the modal
 * gate and the pad, its panels, B and Escape, and the one `@defer` door to
 * the three.js chunk — against the real en.json. The kitchen view inside it
 * has its own specs (`features/cafe-3d`).
 */

const EN_JSON = ['public/i18n/en.json', 'apps/pmd-online/public/i18n/en.json']
    .map(path => join(process.cwd(), path))
    .find(existsSync);
const EN = JSON.parse(readFileSync(EN_JSON!, 'utf-8')) as Record<string, unknown>;

function lookup(key: string): string {
    let node: unknown = EN;
    for (const part of key.split('.')) node = (node as Record<string, unknown> | undefined)?.[part];
    if (typeof node !== 'string') throw new Error(`missing en.json key: ${key}`);
    return node;
}

const transStub = {
    instant: (key: string) => {
        try {
            return lookup(key);
        } catch {
            return key;
        }
    },
};

/** Stands in for the lobby / results — any dialog-shaped panel the view opens. */
@Component({ standalone: true, template: `<button type="button">ok</button>` })
class StandInPanelComponent {
    readonly ref = inject(DialogRef);
}

function fakeDialogs() {
    const claims: DialogInputClaim[] = [];
    const releaseModal = vi.fn();
    return {
        claims,
        releaseModal,
        service: {
            holdModal: vi.fn(() => releaseModal),
            claimInput: vi.fn((claim: DialogInputClaim) => {
                claims.push(claim);
                return () => {
                    const index = claims.indexOf(claim);
                    if (index >= 0) claims.splice(index, 1);
                };
            }),
            drivesInput: () => false,
        },
    };
}

async function render() {
    const dialogs = fakeDialogs();
    await TestBed.configureTestingModule({
        imports: [Cafe3dOverlayComponent],
        // Manual: the kitchen's chunk is three.js and a WebGL canvas, neither
        // of which this surface's spec is about. Manual holds the block's
        // trigger; `skipDeferredMetadata` below keeps compileComponents from
        // importing the chunk anyway.
        deferBlockBehavior: DeferBlockBehavior.Manual,
        providers: [
            { provide: TranslationService, useValue: transStub },
            { provide: DialogService, useValue: dialogs.service },
        ],
    }).compileComponents();
    const fixture = TestBed.createComponent(Cafe3dOverlayComponent);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;
    const panels = fixture.debugElement.injector.get(FullViewPanels);
    const settle = async () => {
        fixture.detectChanges();
        await fixture.whenStable();
        fixture.detectChanges();
    };
    return { fixture, el, dialogs, panels, settle };
}

describe("Spinda's Café in 3D — the kitchen in full view", () => {
    // The kitchen's module graph is most of the game; importing it just to
    // compile the surface cost the first test 1.5s alone and >5s in the full
    // suite. Nothing here overrides or renders it, so it is never loaded.
    let restoreDeferredMetadata: () => void;
    beforeAll(() => (restoreDeferredMetadata = skipDeferredMetadata(Cafe3dOverlayComponent)));
    afterAll(() => restoreDeferredMetadata());
    afterEach(() => TestBed.resetTestingModule());

    it('is a modal dialog named for the café, with Leave on the bar — not a CDK pane', async () => {
        const { el } = await render();
        const root = el.querySelector<HTMLElement>('.cafe .full-view')!;
        expect(root.getAttribute('role')).toBe('dialog');
        expect(root.getAttribute('aria-modal')).toBe('true');
        expect(el.querySelector(`#${root.getAttribute('aria-labelledby')}`)?.textContent?.trim()).toBe(
            lookup('story.restaurant.cafe3d.title'),
        );
        expect([...el.querySelectorAll('.bar button')].map(b => b.textContent?.trim())).toEqual([
            lookup('story.restaurant.cafe3d.leave'),
        ]);
        expect(el.querySelector('app-pmd-dialog-frame')).toBeNull();
        expect(document.activeElement).toBe(root);
    });

    it('defers the kitchen so three.js stays out of the main bundle', async () => {
        const { fixture, el } = await render();
        expect(await fixture.getDeferBlocks()).toHaveLength(1);
        expect(el.querySelector('app-cafe-3d-view')).toBeNull();
    });

    it('holds the "UI is up" gate — the walker stops — and the pad for as long as it is up', async () => {
        const { fixture, el, dialogs } = await render();
        expect(dialogs.service.holdModal).toHaveBeenCalledOnce();
        expect(dialogs.claims).toHaveLength(1);
        expect(dialogs.claims[0].element).toBe(el.querySelector('.cafe .full-view'));
        expect(dialogs.claims[0].guardConfirm).toBe(true);
        fixture.destroy();
        expect(dialogs.releaseModal).toHaveBeenCalledOnce();
        expect(dialogs.claims).toHaveLength(0);
    });

    it('B and Leave take the café down through its own host, not the pond\'s', async () => {
        const { el, dialogs } = await render();
        const close = vi.spyOn(TestBed.inject(Cafe3dOverlayService), 'close');
        const pondClose = vi.spyOn(TestBed.inject(PondOverlayService), 'close');
        dialogs.claims[0].cancel();
        expect(close).toHaveBeenCalledOnce();
        el.querySelector<HTMLButtonElement>('.bar .leave')!.click();
        expect(close).toHaveBeenCalledTimes(2);
        expect(pondClose).not.toHaveBeenCalled();
    });

    describe('panels over the kitchen', () => {
        it('a modal panel makes the kitchen and the bar inert until it closes', async () => {
            const { el, panels, settle } = await render();
            const surface = el.querySelector<HTMLElement>('.surface')!;
            expect(surface.hasAttribute('inert')).toBe(false);
            const ref = panels.open(StandInPanelComponent, { ariaLabel: "Chef's table" });
            await settle();
            expect(surface.hasAttribute('inert')).toBe(true);
            expect(el.querySelector('[role="dialog"][aria-label="Chef\'s table"]')).not.toBeNull();
            ref.close();
            await settle();
            expect(surface.hasAttribute('inert')).toBe(false);
        });

        it('the docked planner leaves the kitchen live', async () => {
            const { el, panels, settle } = await render();
            panels.open(StandInPanelComponent, { modal: false });
            await settle();
            expect(el.querySelector<HTMLElement>('.surface')!.hasAttribute('inert')).toBe(false);
        });

        it('Escape shuts the top panel first, then leaves the café', async () => {
            const { el, panels, settle } = await render();
            const close = vi.spyOn(TestBed.inject(Cafe3dOverlayService), 'close');
            const ref = panels.open(StandInPanelComponent);
            const closed = vi.fn();
            ref.closed.subscribe(closed);
            await settle();
            const escape = () =>
                el.querySelector('.full-view')!.dispatchEvent(
                    new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }),
                );
            escape();
            await settle();
            expect(closed).toHaveBeenCalledOnce();
            expect(close).not.toHaveBeenCalled();
            escape();
            expect(close).toHaveBeenCalledOnce();
        });

        it('a panel that waits for an answer (the results) is not dismissed by Escape — and the café stays', async () => {
            const { el, panels, settle } = await render();
            const close = vi.spyOn(TestBed.inject(Cafe3dOverlayService), 'close');
            const ref = panels.open(StandInPanelComponent, { disableClose: true });
            const closed = vi.fn();
            ref.closed.subscribe(closed);
            await settle();
            el.querySelector('.full-view')!.dispatchEvent(
                new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }),
            );
            expect(closed).not.toHaveBeenCalled();
            expect(close).not.toHaveBeenCalled();
        });

        it('leaving answers every waiting panel with nothing, so the view\'s awaits end', async () => {
            const { fixture, panels, settle } = await render();
            const ref = panels.open(StandInPanelComponent, { disableClose: true });
            const closed = vi.fn();
            ref.closed.subscribe(closed);
            await settle();
            fixture.destroy();
            expect(closed).toHaveBeenCalledWith(undefined);
        });
    });
});
