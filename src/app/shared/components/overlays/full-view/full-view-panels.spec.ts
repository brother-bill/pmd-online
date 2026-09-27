import { Component, inject } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { DialogService, type DialogInputClaim } from '../../../../core/services/dialog/dialog.service';
import { FullViewPanels } from './full-view-panels';
import { FullViewPanelsComponent } from './full-view-panels.component';

/**
 * Panels over a full-view surface (the 3D café's lobby, day card, results,
 * pause…) instead of CDK dialogs stacked on it — owner playtest 2026-09-27.
 * The components are the ones the 2D café opens as dialogs, unchanged: they
 * inject `DIALOG_DATA` and a `DialogRef`, and these pin that a panel gives
 * them both, plus what the pane used to give the player — a role and a
 * name, the pad, and B/Escape that respect `disableClose`.
 */

/** A dialog-shaped component, as the café's shared panels are. */
@Component({
    standalone: true,
    template: `
        <p class="said">{{ data.say }}</p>
        <button type="button" class="answer" (click)="ref.close('picked')">Pick</button>
    `,
})
class SayPanelComponent {
    readonly data = inject<{ say: string }>(DIALOG_DATA);
    readonly ref = inject<DialogRef<string>>(DialogRef);
}

@Component({
    standalone: true,
    imports: [FullViewPanelsComponent],
    providers: [FullViewPanels],
    template: `<div style="position: relative"><app-full-view-panels /></div>`,
})
class SurfaceComponent {
    readonly panels = inject(FullViewPanels);
}

function fakeDialogs() {
    const claims: DialogInputClaim[] = [];
    return {
        claims,
        service: {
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
        imports: [SurfaceComponent],
        providers: [{ provide: DialogService, useValue: dialogs.service }],
    }).compileComponents();
    const fixture = TestBed.createComponent(SurfaceComponent);
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;
    const panels = fixture.componentInstance.panels;
    const settle = async () => {
        fixture.detectChanges();
        await fixture.whenStable();
        fixture.detectChanges();
    };
    return { fixture, el, panels, dialogs, settle };
}

describe('FullViewPanels — dialog-shaped components as panels over a full view', () => {
    afterEach(() => TestBed.resetTestingModule());

    it('renders the component with its data and a ref whose close() answers the opener', async () => {
        const { el, panels, settle } = await render();
        const ref = panels.open<SayPanelComponent, { say: string }, string>(SayPanelComponent, {
            data: { say: 'Day 1' },
            ariaLabel: 'Day card',
        });
        const answers: (string | undefined)[] = [];
        ref.closed.subscribe(answer => answers.push(answer));
        await settle();

        const panel = el.querySelector<HTMLElement>('.panel')!;
        expect(panel.querySelector('.said')?.textContent).toBe('Day 1');
        expect(panel.getAttribute('role')).toBe('dialog');
        expect(panel.getAttribute('aria-modal')).toBe('true');
        expect(panel.getAttribute('aria-label')).toBe('Day card');
        expect(panels.blocking()).toBe(true);

        panel.querySelector<HTMLButtonElement>('.answer')!.click();
        await settle();
        expect(answers).toEqual(['picked']);
        expect(el.querySelector('.panel')).toBeNull();
        expect(panels.blocking()).toBe(false);
    });

    it('claims the pad for each panel — B cancels it, with the yes/no grace — and gives it back', async () => {
        const { el, panels, dialogs, settle } = await render();
        const ref = panels.open(SayPanelComponent, { data: { say: 'x' } });
        const closed = vi.fn();
        ref.closed.subscribe(closed);
        await settle();

        expect(dialogs.claims).toHaveLength(1);
        expect(dialogs.claims[0].element).toBe(el.querySelector('.panel'));
        expect(dialogs.claims[0].guardConfirm).toBe(true);
        dialogs.claims[0].cancel();
        await settle();
        expect(closed).toHaveBeenCalledWith(undefined);
        expect(dialogs.claims).toHaveLength(0);
    });

    it('a panel that must be answered (disableClose) refuses B and Escape', async () => {
        const { panels, dialogs, settle } = await render();
        const ref = panels.open(SayPanelComponent, { data: { say: 'results' }, disableClose: true });
        const closed = vi.fn();
        ref.closed.subscribe(closed);
        await settle();

        dialogs.claims[0].cancel();
        expect(panels.cancelTop()).toBe(true);
        expect(closed).not.toHaveBeenCalled();
        // …and a component can lift that itself (the planner does, per edit).
        ref.disableClose = false;
        expect(panels.cancelTop()).toBe(true);
        expect(closed).toHaveBeenCalledOnce();
    });

    it('cancelTop is the TOP panel, and says so when there is none', async () => {
        const { panels, settle } = await render();
        expect(panels.cancelTop()).toBe(false);
        const under = panels.open(SayPanelComponent, { data: { say: 'pause' } });
        const over = panels.open(SayPanelComponent, { data: { say: 'settings' } });
        const underClosed = vi.fn();
        const overClosed = vi.fn();
        under.closed.subscribe(underClosed);
        over.closed.subscribe(overClosed);
        await settle();

        expect(panels.cancelTop()).toBe(true);
        expect(overClosed).toHaveBeenCalledOnce();
        expect(underClosed).not.toHaveBeenCalled();
        expect(panels.stack()).toHaveLength(1);
    });

    it('a docked panel (the planner) has no scrim, is not modal, and leaves the surface live', async () => {
        const { el, panels, settle } = await render();
        panels.open(SayPanelComponent, { data: { say: 'plan' }, modal: false, ariaLabel: 'Planning' });
        await settle();
        const layer = el.querySelector<HTMLElement>('.layer')!;
        expect(layer.classList.contains('docked')).toBe(true);
        expect(layer.querySelector('.panel')?.hasAttribute('aria-modal')).toBe(false);
        expect(panels.blocking()).toBe(false);
    });

    it('confirm() is the yes/no as an alertdialog named by its title, answered by its buttons only', async () => {
        const { el, panels, settle } = await render();
        const answer = panels.confirm({ title: 'Leave the café?', body: 'Today is lost.', confirmLabel: 'Leave', cancelLabel: 'Stay' });
        await settle();
        const panel = el.querySelector<HTMLElement>('.panel')!;
        expect(panel.getAttribute('role')).toBe('alertdialog');
        expect(panel.getAttribute('aria-label')).toBe('Leave the café?');
        expect(panels.cancelTop()).toBe(true);
        expect(el.querySelector('.panel')).not.toBeNull();

        const leave = [...panel.querySelectorAll<HTMLButtonElement>('button')].find(b => b.textContent?.trim() === 'Leave')!;
        leave.click();
        await expect(answer).resolves.toBe(true);
    });

    it('closeAll answers every waiting opener with nothing — the surface is going', async () => {
        const { panels, settle } = await render();
        const a = panels.open(SayPanelComponent, { data: { say: 'a' }, disableClose: true });
        const b = panels.open(SayPanelComponent, { data: { say: 'b' } });
        const answers: unknown[] = [];
        a.closed.subscribe(value => answers.push(['a', value]));
        b.closed.subscribe(value => answers.push(['b', value]));
        await settle();
        panels.closeAll();
        expect(answers).toEqual([['b', undefined], ['a', undefined]]);
        expect(panels.stack()).toHaveLength(0);
    });
});
