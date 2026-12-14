/**
 * The scene editor's undo and redo (doc 90 §4.2): every edit is one step,
 * and none is more than one press from being taken back. Pure and generic:
 * it holds states (packs, for the editor), never diffs, which is cheap
 * because every edit builds a new pack and shares what it did not change.
 *
 * Edits that arrive close together under the same `group` (each key typed
 * into one field) are one step, so Undo takes back the word, not the letter.
 */
export class EditHistory<T> {
    private readonly past: T[] = [];
    private readonly future: T[] = [];
    private lastGroup: string | null = null;

    constructor(private readonly limit: number) {}

    /**
     * Record that `before` is being replaced. A `group` equal to the last
     * edit's folds this edit into that step (the state before the group's
     * first edit stays the one Undo returns to).
     */
    record(before: T, group: string | null = null): void {
        this.future.length = 0;
        if (group !== null && group === this.lastGroup && this.past.length > 0) return;
        this.past.push(before);
        if (this.past.length > this.limit) this.past.shift();
        this.lastGroup = group;
    }

    /** End the current group, so the next edit is its own step (a field lost focus). */
    seal(): void {
        this.lastGroup = null;
    }

    get canUndo(): boolean {
        return this.past.length > 0;
    }

    get canRedo(): boolean {
        return this.future.length > 0;
    }

    /** The state to go back to from `current`, or null with nothing to undo. */
    undo(current: T): T | null {
        const previous = this.past.pop();
        if (previous === undefined) return null;
        this.future.push(current);
        this.lastGroup = null;
        return previous;
    }

    /** The state to go forward to from `current`, or null with nothing to redo. */
    redo(current: T): T | null {
        const next = this.future.pop();
        if (next === undefined) return null;
        this.past.push(current);
        this.lastGroup = null;
        return next;
    }
}
