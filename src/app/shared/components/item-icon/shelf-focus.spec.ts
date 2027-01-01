import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { injectShelfFocus } from './shelf-focus';

@Component({
    template: `
        <button class="tile">tile</button>
        <div class="panel">
            <div class="panel-actions">
                @if (many()) {<span role="spinbutton" tabindex="0"></span>}
                <button class="action first" [disabled]="refused()">one</button>
                <button class="action second" [disabled]="refused()">all</button>
            </div>
        </div>
    `,
})
class ShelfHostComponent {
    readonly many = signal(false);
    readonly refused = signal(false);
    /** Two shelves, one on show at a time, as the Trade Post's are. */
    readonly other = signal(false);
    readonly cursor = signal(0);
    readonly otherCursor = signal(7);
    readonly drawn = signal(true);
    readonly moves: string[] = [];
    readonly shelfFocus = injectShelfFocus({
        grid: () =>
            this.drawn()
                ? { pointTo: index => this.moves.push(`point ${index}`), restoreCursor: index => this.moves.push(`restore ${index}`) }
                : undefined,
        cursor: () => (this.other() ? this.otherCursor : this.cursor),
    });
}

describe('injectShelfFocus', () => {
    async function render() {
        const fixture = TestBed.createComponent(ShelfHostComponent);
        const root = fixture.nativeElement as HTMLElement;
        document.body.append(root);
        await fixture.whenStable();
        const focused = () => document.activeElement;
        return { fixture, host: fixture.componentInstance, root, focused };
    }

    afterEach(() => document.body.replaceChildren());

    it('points the grid and the cursor at a tile, and the cursor alone while no shelf is drawn', async () => {
        const { host } = await render();
        host.shelfFocus.point(3);
        expect(host.cursor()).toBe(3);
        host.drawn.set(false);
        host.shelfFocus.point(4);
        expect(host.cursor()).toBe(4);
        expect(host.moves).toEqual(['point 3']);
    });

    it('opens the pane on How many, or on its first move', async () => {
        const { fixture, host, root, focused } = await render();
        host.shelfFocus.open(1);
        await fixture.whenStable();
        expect(focused()).toBe(root.querySelector('.first'));
        expect(host.shelfFocus.inPane()).toBe(true);

        host.many.set(true);
        host.shelfFocus.open(2);
        await fixture.whenStable();
        expect(focused()).toBe(root.querySelector('[role="spinbutton"]'));
    });

    it('leaves focus on the tile when the pane has nothing to press', async () => {
        const { fixture, host, root, focused } = await render();
        host.refused.set(true);
        const tile = root.querySelector<HTMLElement>('.tile')!;
        tile.focus();
        host.shelfFocus.open(0);
        await fixture.whenStable();
        expect(focused()).toBe(tile);
        expect(host.shelfFocus.inPane()).toBe(false);
    });

    it('goes back to the cursor of the shelf on show, as it was when asked', async () => {
        const { fixture, host } = await render();
        host.cursor.set(5);
        host.shelfFocus.back();
        host.cursor.set(0);
        await fixture.whenStable();
        host.other.set(true);
        host.shelfFocus.back();
        await fixture.whenStable();
        expect(host.moves).toEqual(['restore 5', 'restore 7']);
    });
});
