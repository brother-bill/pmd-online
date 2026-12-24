/**
 * Tells a mouse the player moved onto a row from one that was already there.
 *
 * A list that opens, or is rebuilt, under a mouse at rest gets a
 * `pointerenter` on whatever row lands there, and a menu that follows the
 * hover would take its cursor off the row it opened on (the bag's own first
 * item, the item just taken into the bag) though nobody moved. The browser
 * sends that enter from the spot the pointer already was, where a real one
 * comes before its own `pointermove`, so it is from somewhere new.
 *
 * Listens on `document` in the capture phase until `release()`.
 */
export class RestingPointer {
    private last: { x: number; y: number } | null = null;

    constructor(private readonly document: Document) {
        document.addEventListener('pointermove', this.keep, true);
        document.addEventListener('pointerdown', this.keep, true);
    }

    release(): void {
        this.document.removeEventListener('pointermove', this.keep, true);
        this.document.removeEventListener('pointerdown', this.keep, true);
    }

    /**
     * This `pointerenter` came to the pointer, not the pointer to it. So is
     * one before any move was heard: the menu was made under a mouse that
     * has been still since (a floor entered by keyboard).
     */
    isResting(event: PointerEvent): boolean {
        return this.last === null || (this.last.x === event.clientX && this.last.y === event.clientY);
    }

    private readonly keep = (event: PointerEvent): void => {
        this.last = { x: event.clientX, y: event.clientY };
    };
}
