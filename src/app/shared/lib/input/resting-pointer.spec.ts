import { RestingPointer } from './resting-pointer';

describe('RestingPointer', () => {
    const at = (type: string, clientX: number, clientY: number) => new PointerEvent(type, { clientX, clientY });

    it('a pointerenter where the pointer already was is at rest; one from anywhere else is a move', () => {
        const pointer = new RestingPointer(document);
        document.body.dispatchEvent(new PointerEvent('pointermove', { clientX: 40.5, clientY: 90.25, bubbles: true }));
        expect(pointer.isResting(at('pointerenter', 40.5, 90.25))).toBe(true);
        expect(pointer.isResting(at('pointerenter', 40.5, 89.75))).toBe(false);
        pointer.release();
    });

    it('a press counts as a place too, a pointer not heard from yet has not moved, and nothing is heard after release', () => {
        const pointer = new RestingPointer(document);
        expect(pointer.isResting(at('pointerenter', 3, 4))).toBe(true);
        document.dispatchEvent(at('pointerdown', 7, 8));
        expect(pointer.isResting(at('pointerenter', 7, 8))).toBe(true);
        pointer.release();
        document.dispatchEvent(at('pointermove', 1, 2));
        expect(pointer.isResting(at('pointerenter', 1, 2))).toBe(false);
    });
});
