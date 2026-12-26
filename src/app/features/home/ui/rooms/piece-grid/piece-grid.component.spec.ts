import { signal } from '@angular/core';
import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { TranslateModule } from '@ngx-translate/core';

import { DialogService } from '../../../../../core/services/dialog/dialog.service';
import { BALANCE } from '../../../../../shared/config/balance.config';
import type { CatalogPiece } from '../../../view-3d/rooms/pack-room-decor';
import { WaresTrackedService } from '../../../services/wares-tracked.service';
import { PieceGridComponent } from './piece-grid.component';
import { fitTiles, pageOf } from './tile-page';

describe('fitTiles', () => {
    const tile = { tileWidth: 40, tileHeight: 60, gap: 3 };

    it('counts whole tiles only', () => {
        expect(fitTiles({ ...tile, width: 169, height: 186 })).toEqual({ columns: 4, rows: 3, taller: 0, rowGap: 3 });
        expect(fitTiles({ ...tile, width: 168, height: 185 })).toMatchObject({ columns: 3, rows: 2 });
    });

    it('never cuts a row, whatever the height, and never leaves room for one more', () => {
        for (let height = 60; height < 700; height++) {
            const { rows, rowGap, taller } = fitTiles({ ...tile, width: 300, height, grow: 16 })!;
            expect(rows * (60 + taller) + (rows - 1) * rowGap).toBeLessThanOrEqual(height);
            expect((rows + 1) * 60 + rows * 3).toBeGreaterThan(height);
        }
    });

    it('has one tile where there is hardly room, and none for a box that is not laid out', () => {
        expect(fitTiles({ ...tile, width: 10, height: 10 })).toMatchObject({ columns: 1, rows: 1 });
        expect(fitTiles({ ...tile, width: 0, height: 200 })).toBeNull();
    });

    it('finds the page of a tile, also of one past the end', () => {
        expect([0, 11, 12, 99].map(index => pageOf(index, 12, 30))).toEqual([0, 0, 1, 2]);
        expect(pageOf(5, 12, 0)).toBe(0);
    });
});

describe('PieceGridComponent', () => {
    const pieces = Array.from({ length: 100 }, (_, i) => ({ name: `P${i}`, label: `Piece ${i}`, file: 0, picture: `P${i}` }) as unknown as CatalogPiece);
    let room: { width: number; height: number };
    let resized: () => void;
    let fixture: ComponentFixture<PieceGridComponent>;

    beforeEach(() => {
        // jsdom lays nothing out: a box of 4 x 3 tiles of 54px.
        room = { width: 175, height: 195 };
        vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockImplementation(() => room.width);
        vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockImplementation(() => room.height);
        vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockImplementation(function (this: HTMLElement) {
            // As high as its picture and 28px of words, at least 54.
            return 28 + Number.parseFloat(this.closest<HTMLElement>('.grid')?.style.getPropertyValue('--picture') || '32');
        });
        vi.stubGlobal('ResizeObserver', class {
            constructor(call: () => void) { resized = call; }
            observe() { /* driven by the spec */ }
            disconnect() { /* nothing */ }
        });
        TestBed.configureTestingModule({
            imports: [PieceGridComponent, TranslateModule.forRoot()],
            providers: [{ provide: WaresTrackedService, useValue: { wants: () => false, version: signal(0) } }],
        });
    });
    afterEach(() => {
        vi.unstubAllGlobals();
        vi.restoreAllMocks();
    });

    async function open(inputs: Record<string, unknown> = {}): Promise<HTMLElement> {
        fixture = TestBed.createComponent(PieceGridComponent);
        for (const [key, value] of Object.entries({ pieces, ...inputs })) fixture.componentRef.setInput(key, value);
        document.body.append(fixture.nativeElement);
        await settle();
        return fixture.nativeElement;
    }
    const settle = async () => {
        fixture.detectChanges();
        await fixture.whenStable();
        fixture.detectChanges();
    };
    const names = (root: HTMLElement) => [...root.querySelectorAll<HTMLElement>('[data-piece]')].map(({ dataset }) => dataset['piece']);
    const wheel = (root: HTMLElement, deltaY: number) => {
        const event = new WheelEvent('wheel', { deltaY, bubbles: true, cancelable: true });
        root.querySelector('.grid')!.dispatchEvent(event);
        return event;
    };
    const resize = (width: number, height: number) => {
        room = { width, height };
        resized();
    };

    it('shows as many whole tiles as fit, and no scroll region', async () => {
        const root = await open();
        expect(names(root)).toHaveLength(12);
        expect(root.querySelector('[appPmdDialogScroll]')).toBeNull();
        expect(root.querySelectorAll('app-pmd-cursor-rail button')).toHaveLength(2);
    });

    it('goes a row with Up and Down, and out of the tiles past the last and the first row', async () => {
        const walk = vi.spyOn(TestBed.inject(DialogService), 'walkFocus').mockImplementation(() => undefined);
        // 4 columns, 10 tiles: the last row has two.
        const root = await open({ pieces: pieces.slice(0, 10) });
        const tiles = [...root.querySelectorAll<HTMLElement>('[data-piece]')];
        const press = (key: string) => {
            const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true });
            document.activeElement!.dispatchEvent(event);
            return event.defaultPrevented;
        };
        const on = () => (document.activeElement as HTMLElement).dataset['piece'];
        tiles[2].focus();
        expect(press('ArrowDown')).toBe(true);
        expect(on()).toBe('P6');
        press('ArrowDown');
        expect(on()).toBe('P9');
        expect(walk).not.toHaveBeenCalled();
        tiles[8].focus();
        press('ArrowDown');
        expect(on()).toBe('P9');
        expect(walk).toHaveBeenLastCalledWith(1);
        tiles[6].focus();
        press('ArrowUp');
        expect(on()).toBe('P2');
        expect(walk).toHaveBeenCalledTimes(1);
        press('ArrowUp');
        expect(on()).toBe('P0');
        expect(walk).toHaveBeenLastCalledWith(-1);
        press('ArrowRight');
        expect(walk).toHaveBeenLastCalledWith(1);
        expect(press('Enter')).toBe(false);
    });

    it('turns one page a wheel gesture, however many events a trackpad sends', async () => {
        let now = 1000;
        vi.spyOn(performance, 'now').mockImplementation(() => now);
        const root = await open();
        for (let i = 0; i < 40; i++, now += 16) expect(wheel(root, 12).defaultPrevented).toBe(true);
        await settle();
        expect(names(root)[0]).toBe('P12');
        now += BALANCE.listWheelGapMs;
        wheel(root, 12);
        await settle();
        expect(names(root)[0]).toBe('P24');
        now += BALANCE.listWheelGapMs;
        wheel(root, -12);
        await settle();
        expect(names(root)[0]).toBe('P12');
    });

    it('turns with a sideways swipe', async () => {
        const root = await open();
        const send = (type: string, clientX: number) => {
            const event = new MouseEvent(type, { bubbles: true, clientX, clientY: 50 });
            Object.assign(event, { pointerId: 1, pointerType: 'touch' });
            root.querySelector('.grid')!.dispatchEvent(event);
        };
        send('pointerdown', 150);
        send('pointerup', 60);
        await settle();
        expect(names(root)[0]).toBe('P12');
    });

    it('draws a recount at once, and keeps the first tile on the page through it', async () => {
        const root = await open();
        wheel(root, 12);
        await settle();
        // Smaller, then as it was: no drift. Nothing is awaited: it is drawn before the browser paints.
        resize(175, 130);
        expect(names(root)).toHaveLength(8);
        expect(names(root)).toContain('P12');
        resize(90, 70);
        expect(names(root)).toEqual(['P12', 'P13']);
        resize(175, 195);
        expect(names(root)[0]).toBe('P12');
        expect(names(root)).toHaveLength(12);
    });

    it('keeps the chosen tile on the page through a recount', async () => {
        const root = await open({ chosen: 'P23' });
        expect(names(root)).toContain('P23');
        for (const [width, height] of [[90, 70], [175, 400], [48, 195]]) {
            resize(width, height);
            expect(names(root)).toContain('P23');
        }
    });

    it('keeps the focus: on its tile through a recount, on the one in its place through a page turn', async () => {
        const root = await open();
        root.querySelector<HTMLElement>('[data-piece="P10"]')!.focus();
        resize(90, 130);
        await settle();
        expect((document.activeElement as HTMLElement).dataset['piece']).toBe('P10');
        resize(175, 195);
        await settle();
        wheel(root, 12);
        await settle();
        expect((document.activeElement as HTMLElement).dataset['piece']).toBe('P22');
    });

    it('stays on its page when the chosen piece is put back, and opens there again', async () => {
        const root = await open({ place: 'spec', chosen: null });
        wheel(root, 12);
        await settle();
        root.querySelector<HTMLElement>('[data-piece="P15"]')!.click();
        fixture.componentRef.setInput('chosen', 'P15');
        await settle();
        fixture.componentRef.setInput('chosen', null);
        await settle();
        expect(names(root)[0]).toBe('P12');
        fixture.destroy();
        expect(names(await open({ place: 'spec' }))).toContain('P15');
    });
});
