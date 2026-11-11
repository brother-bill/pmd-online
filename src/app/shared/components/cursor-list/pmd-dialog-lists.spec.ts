import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import type { ComponentFixture } from '@angular/core/testing';
import { Subject } from 'rxjs';
import { LibGamepadService, LibSoundFxService } from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';
import { DialogService } from '../../../core/services/dialog/dialog.service';
import { DialogPageInputService } from '../../../core/services/input/dialog-page-input.service';
import { pullPageTrigger } from '../../../../testing/fake-gamepad';
import { PmdDialogFrameComponent } from '../dialog/pmd-dialog-frame/pmd-dialog-frame.component';
import { PmdCursorListDirective } from './pmd-cursor-list.directive';
import { PmdCursorRowDirective } from './pmd-cursor-row.directive';
import { PmdCursorRailComponent } from './pmd-cursor-rail.component';

@Component({
    imports: [
        PmdDialogFrameComponent,
        PmdCursorListDirective,
        PmdCursorRowDirective,
        PmdCursorRailComponent,
    ],
    template: `
        <app-pmd-dialog-frame title="Two lists" scroll="none">
            @for (name of names(); track name) {
            <section>
                <ul
                    [appPmdCursorList]="empty() ? [] : items"
                    [ariaLabel]="name"
                    [pageSize]="2"
                    #list="appPmdCursorList">
                    @for (slot of list.window(); track slot.item) {
                    <li [appPmdCursorRow]="slot">
                        <button
                            [attr.tabindex]="slot.active ? 0 : -1"
                            (focus)="list.pointTo(slot.index)">
                            {{ name }} {{ slot.item }}
                        </button>
                    </li>
                    }
                </ul>
                <app-pmd-cursor-rail [list]="list" />
            </section>
            }
            <button pmdDialogFooter>Close</button>
        </app-pmd-dialog-frame>
    `,
})
class HostComponent {
    readonly names = signal(['Bag', 'Vault']);
    readonly empty = signal(false);
    readonly items = [0, 1, 2, 3, 4, 5];
}

describe('frame list coordination', () => {
    let fixture: ComponentFixture<HostComponent>;
    let host: HTMLElement;
    const walkFocus = vi.fn();

    beforeEach(async () => {
        walkFocus.mockReset();
        await TestBed.configureTestingModule({
            imports: [HostComponent],
            providers: [
                {
                    provide: TranslationService,
                    useValue: {
                        instant: (key: string, params?: Record<string, unknown>) =>
                            `${key} ${JSON.stringify(params ?? {})}`,
                    },
                },
                // The frame is the pane input drives, as a CDK pane would be.
                { provide: DialogService, useValue: { walkFocus, inputPane: () => host } },
                { provide: LibSoundFxService, useValue: { play: vi.fn() } },
                {
                    provide: LibGamepadService,
                    useValue: {
                        // The pad family a lib-game-glyph prints for.
                        deviceFamily: signal('xbox'),
                        registerAction: vi.fn(),
                        unregisterAction: vi.fn(),
                        buttonEvents: () => new Subject(),
                    },
                },
            ],
        }).compileComponents();
        fixture = TestBed.createComponent(HostComponent);
        host = fixture.nativeElement;
        await settle();
    });

    async function settle(): Promise<void> {
        fixture.detectChanges();
        await fixture.whenStable();
        fixture.detectChanges();
    }

    function lists(): HTMLElement[] {
        return Array.from(host.querySelectorAll('ul'));
    }

    function visibleRails(): HTMLElement[] {
        return Array.from(host.querySelectorAll<HTMLElement>('app-pmd-cursor-rail')).filter(
            rail => rail.style.display !== 'none',
        );
    }

    async function press(key: string): Promise<KeyboardEvent> {
        const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true });
        document.activeElement!.dispatchEvent(event);
        await settle();
        return event;
    }

    it('has one named footer pager, while descriptions still belong to each list', () => {
        expect(visibleRails()).toHaveLength(1);
        expect(visibleRails()[0].closest('.frame-foot')).not.toBeNull();
        expect(visibleRails()[0].textContent).toContain('Bag');
        const descriptions = lists().map(list => list.getAttribute('aria-describedby'));
        expect(new Set(descriptions).size).toBe(2);
        for (const id of descriptions) expect(document.getElementById(id!)).not.toBeNull();
    });

    it('switches lists with Left/Right and preserves each cursor with Up/Down', async () => {
        lists()[0].querySelector('button')!.focus();
        await press('ArrowDown');
        expect(document.activeElement?.textContent?.trim()).toBe('Bag 1');
        await press('ArrowRight');
        expect(document.activeElement?.textContent?.trim()).toBe('Vault 0');
        expect(visibleRails()[0].textContent).toContain('Vault');
        await press('ArrowDown');
        await press('ArrowLeft');
        expect(document.activeElement?.textContent?.trim()).toBe('Bag 1');
        await press('ArrowRight');
        expect(document.activeElement?.textContent?.trim()).toBe('Vault 1');
    });

    it('leaves Tab alone and declines the outer arrows so the pad can reach Close', async () => {
        lists()[0].querySelector('button')!.focus();
        expect((await press('Tab')).defaultPrevented).toBe(false);
        await press('ArrowLeft');
        expect(walkFocus).toHaveBeenLastCalledWith(-1);
        await press('ArrowRight');
        await press('ArrowRight');
        expect(walkFocus).toHaveBeenLastCalledWith(1);
    });

    it('pages only the active list from the pad, the keys and touch, wherever focus is', async () => {
        // Focus on Close, nothing selected: the frame's first list is active.
        const close = host.querySelector<HTMLButtonElement>('[pmdDialogFooter]')!;
        close.focus();
        pullPageTrigger(TestBed.inject(DialogPageInputService), 1);
        await settle();
        expect(lists()[0].textContent).toContain('Bag 2');
        expect(lists()[1].textContent).toContain('Vault 0');
        expect(document.activeElement).toBe(close);
        await press('PageUp');
        expect(lists()[0].textContent).toContain('Bag 0');

        lists()[1].querySelector('button')!.focus();
        await settle();
        pullPageTrigger(TestBed.inject(DialogPageInputService), 1);
        await settle();
        expect(document.activeElement?.textContent?.trim()).toBe('Vault 2');
        expect(lists()[0].textContent).toContain('Bag 0');
        const next = visibleRails()[0].querySelectorAll<HTMLButtonElement>('.chev')[1];
        next.focus();
        next.click();
        await settle();
        expect(lists()[1].textContent).toContain('Vault 4');
        expect(lists()[0].textContent).toContain('Bag 0');
    });

    it('can switch to and leave empty lists without trapping focus', async () => {
        fixture.componentInstance.empty.set(true);
        await settle();
        lists()[0].focus();
        await press('ArrowRight');
        expect(document.activeElement).toBe(lists()[1]);
        await press('ArrowRight');
        expect(walkFocus).toHaveBeenLastCalledWith(1);
    });

    it('returns to the local pager when a conditional list disappears', async () => {
        lists()[1].querySelector('button')!.focus();
        await settle();
        fixture.componentInstance.names.set(['Bag']);
        await settle();
        expect(visibleRails()).toHaveLength(1);
        expect(visibleRails()[0].closest('.frame-foot')).toBeNull();
        expect(lists()[0].getAttribute('aria-describedby')).toBeTruthy();
    });
});
