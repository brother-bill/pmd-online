import { Component, signal } from '@angular/core';
import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { Tab, TabContent, TabList, TabPanel, Tabs } from '@angular/aria/tabs';
import { describe, expect, it } from 'vitest';

import { PanelNotATabStopDirective } from './panel-not-a-tab-stop.directive';

/**
 * `@angular/aria`'s `TabPanelPattern` gives every VISIBLE panel
 * `tabindex="0"` without asking whether the panel holds focusable content.
 * Ours do — an `ngGrid focusMode="roving"` is already its own single tab stop
 * — so under the ARIA APG the panel must NOT also be in the tab sequence.
 *
 * This renders the real `ngTabPanel` rather than a stand-in, because what
 * could quietly undo the fix is invisible to a stand-in: an `@angular/aria`
 * upgrade that reads the panel's tab index some other way. Three bindings
 * that LOOK like they would work do not (a template `[attr.tabindex]`, the
 * same binding from a directive `host`, an `afterRenderEffect`) — see the
 * directive's doc — so "it is still `-1` after a real render" is the only
 * assertion worth making, and it is made against both panel states.
 */
@Component({
    standalone: true,
    imports: [Tabs, TabList, Tab, TabPanel, TabContent, PanelNotATabStopDirective],
    template: `
        <div ngTabs>
            <div ngTabList [selectedTab]="side()" (selectedTabChange)="pick($event)">
                @for (side of sides; track side) {
                <button type="button" ngTab [value]="side" #control="ngTab" (click)="control.open()">
                    {{ side }}
                </button>
                }
            </div>

            @for (side of sides; track side) {
            <div
                class="pane"
                ngTabPanel
                appPanelNotATabStop
                [value]="side"
                [preserveContent]="false">
                <ng-template ngTabContent>
                    <button type="button" class="content">{{ side }} content</button>
                </ng-template>
            </div>
            }
        </div>
    `,
})
class PanelHostComponent {
    readonly sides = ['left', 'right'] as const;
    readonly side = signal<string>('left');

    pick(value: unknown): void {
        if (typeof value === 'string') this.side.set(value);
    }
}

describe('appPanelNotATabStop', () => {
    let fixture: ComponentFixture<PanelHostComponent>;

    function render(): HTMLElement {
        fixture = TestBed.createComponent(PanelHostComponent);
        fixture.detectChanges();
        return fixture.nativeElement as HTMLElement;
    }

    function visiblePane(el: HTMLElement): HTMLElement {
        return el.querySelector<HTMLElement>('[role="tabpanel"]:not([inert])')!;
    }

    it('keeps the visible tabpanel out of the tab sequence', () => {
        const el = render();
        const pane = visiblePane(el);
        // Its content IS focusable — which is exactly the APG condition for a
        // tabpanel not being a tab stop.
        expect(pane.querySelector('button.content')).not.toBeNull();
        expect(pane.getAttribute('tabindex')).toBe('-1');
    });

    it('leaves every panel programmatically focusable, never untabbable-by-absence', () => {
        const el = render();
        for (const pane of el.querySelectorAll<HTMLElement>('[role="tabpanel"]')) {
            // `-1`, not a missing attribute: the panel is still a valid target
            // for the tab strip's `aria-controls` wiring and for scripted focus.
            expect(pane.getAttribute('tabindex')).toBe('-1');
        }
    });

    it('still lets the tab strip select a panel, and the new one is not a tab stop either', () => {
        const el = render();
        const tabs = [...el.querySelectorAll<HTMLButtonElement>('[role="tab"]')];
        tabs[1].click();
        fixture.detectChanges();

        const pane = visiblePane(el);
        expect(pane.textContent).toContain('right content');
        expect(pane.getAttribute('tabindex')).toBe('-1');
    });
});
