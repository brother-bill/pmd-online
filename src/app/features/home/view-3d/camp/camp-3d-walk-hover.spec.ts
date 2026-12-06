import { Camp3dWalkHover } from './camp-3d-walk-hover';

/**
 * The pointing hand over the walked 3D camp (owner report 2026-12-06): what
 * the 2D map's `DistrictScene.updateClickCursor` does over the square's
 * entrances, asked on the scene's frame and shown as the canvas's cursor.
 */
const RECHECK_MS = 200;

function pointer(type: string, pointerType: string, clientX: number, clientY: number, buttons = 0): MouseEvent {
    const event = new MouseEvent(type, { clientX, clientY, buttons });
    Object.defineProperty(event, 'pointerType', { value: pointerType });
    return event;
}

function fixture(answer: (x: number, y: number) => boolean = x => x > 100) {
    const canvas = document.createElement('canvas');
    const ask = vi.fn(answer);
    const hover = new Camp3dWalkHover(canvas, ask, RECHECK_MS);
    const move = (x: number, y: number, buttons = 0, type = 'mouse') => canvas.dispatchEvent(pointer('pointermove', type, x, y, buttons));
    return { canvas, ask, hover, move };
}

describe('Camp3dWalkHover', () => {
    it("turns the canvas's cursor to a pointer over what the plot says a click would use, and back elsewhere", () => {
        const { canvas, ask, hover, move } = fixture();
        move(150, 40);
        hover.frame(0);
        expect(ask).toHaveBeenCalledExactlyOnceWith(150, 40);
        expect(canvas.style.cursor).toBe('pointer');
        move(20, 40);
        hover.frame(16);
        expect(canvas.style.cursor).toBe('');
    });

    it('asks once a frame however many moves came in it, and not at all on a move alone', () => {
        const { ask, hover, move } = fixture();
        move(110, 40);
        move(120, 40);
        move(130, 40);
        expect(ask).not.toHaveBeenCalled();
        hover.frame(0);
        expect(ask).toHaveBeenCalledExactlyOnceWith(130, 40);
    });

    it('asks again while the mouse rests, every recheck, as the camera moves the camp under it (or a dialog comes up over it)', () => {
        let over = false;
        const { canvas, ask, hover, move } = fixture(() => over);
        move(150, 40);
        hover.frame(0);
        expect(canvas.style.cursor).toBe('');
        over = true;
        hover.frame(RECHECK_MS - 1);
        expect(ask).toHaveBeenCalledOnce();
        hover.frame(RECHECK_MS);
        expect(ask).toHaveBeenCalledTimes(2);
        expect(canvas.style.cursor).toBe('pointer');
        over = false;
        hover.frame(2 * RECHECK_MS);
        expect(canvas.style.cursor).toBe('');
    });

    it('drops the hand when the pointer leaves the canvas, and asks nothing until it is back', () => {
        const { canvas, ask, hover, move } = fixture();
        move(150, 40);
        hover.frame(0);
        canvas.dispatchEvent(new MouseEvent('pointerleave'));
        expect(canvas.style.cursor).toBe('');
        hover.frame(1000);
        expect(ask).toHaveBeenCalledOnce();
    });

    it('has no hand for a touch, which has no hover', () => {
        const { canvas, ask, hover, move } = fixture();
        move(150, 40, 1, 'touch');
        hover.frame(0);
        expect(ask).not.toHaveBeenCalled();
        expect(canvas.style.cursor).toBe('');
    });

    it('leaves the hand as it was through a held button (a camera drag), and picks up again once the mouse moves free', () => {
        const { canvas, ask, hover, move } = fixture();
        move(150, 40);
        hover.frame(0);
        move(20, 40, 2);
        hover.frame(16);
        expect(ask).toHaveBeenCalledOnce();
        expect(canvas.style.cursor).toBe('pointer');
        move(20, 40);
        hover.frame(32);
        expect(canvas.style.cursor).toBe('');
    });

    it('stops listening and drops the hand once disposed', () => {
        const { canvas, ask, hover, move } = fixture();
        move(150, 40);
        hover.frame(0);
        hover.dispose();
        expect(canvas.style.cursor).toBe('');
        move(160, 40);
        hover.frame(1000);
        expect(ask).toHaveBeenCalledOnce();
    });
});
