import { signal } from '@angular/core';
import type { LibGamepadDeviceFamily } from '@singularity/ngx-ui';
import { Subject, NEVER } from 'rxjs';

/**
 * The home editor's test doubles, shared by every spec that mounts the real
 * `HomeEditorStore` and `HomeEditorComponent` — the editor's own spec, and
 * the 3D view's input-matrix and a11y specs (ticket #1583, step 3), which
 * mount the same editor docked in the full view.
 */

/** The same in-memory save layer shape the store spec uses. */
export class FakeHomeSave {
    home: Record<string, unknown> = { id: 'main', tier: 1 };
    storage: { itemId: string; qty: number; lockedQty: number }[] = [];
    bag: { itemId: string; qty: number }[] = [];

    profileChanges() {
        return NEVER;
    }

    async getHome() {
        return this.home as never;
    }

    async updateHome(patch: Record<string, unknown>) {
        this.home = { ...this.home, ...patch, id: 'main' };
        return this.home as never;
    }

    async placeHomeItem(itemId: string, patch: Record<string, unknown>) {
        const before = this.home;
        await this.updateHome(patch);
        let consumed = false;
        try {
            consumed = await this.consumeFromStorage(itemId) || await this.removeFromBag(itemId);
            return consumed;
        } finally {
            if (!consumed) this.home = before;
        }
    }

    async getStorage() {
        return this.storage.map(e => ({ ...e }));
    }

    async getBag() {
        return this.bag.map(e => ({ ...e }));
    }

    async consumeFromStorage(itemId: string, qty = 1) {
        const row = this.storage.find(e => e.itemId === itemId);
        if (!row || row.qty < qty) return false;
        row.qty -= qty;
        if (row.qty === 0 && row.lockedQty === 0) {
            this.storage = this.storage.filter(e => e !== row);
        }
        return true;
    }

    async removeFromBag(itemId: string, qty = 1) {
        const row = this.bag.find(e => e.itemId === itemId);
        if (!row || row.qty < qty) return false;
        row.qty -= qty;
        if (row.qty === 0) this.bag = this.bag.filter(e => e !== row);
        return true;
    }

    /**
     * Uncapped here on purpose — these screens are about what the overlay
     * DRAWS, and the cap arithmetic that decides where a picked-up piece
     * lands (and the locked-bin dead end it used to create) is spec'd
     * against the real semantics in `home-editor.store.spec.ts`.
     */
    async storeGranted(itemId: string, qty = 1) {
        const row = this.storage.find(e => e.itemId === itemId);
        if (row) row.qty += qty;
        else this.storage.push({ itemId, qty, lockedQty: 0 });
        return true;
    }

    /**
     * Mirrors SaveService.addToBag, INCLUDING the refusal.
     *
     * The `opts` parameter is not decoration. Without it this double could not
     * express a full bag at all and returned true unconditionally, which made
     * `takeHomeItem`'s refusal branch unreachable — while that method's own
     * docblock promised the refusal. A double that cannot fail the way the real
     * service fails is where a passing test hides a broken one: the sibling
     * fake in `home-editor.store.spec.ts` had exactly this shape, and the
     * pick-up refusal test passed against it for the wrong reason until the
     * 2026-09-20 merge dug it out.
     */
    bagCap = Number.POSITIVE_INFINITY;

    async addToBag(itemId: string, qty = 1, opts: { enforceCap?: boolean } = {}) {
        const used = this.bag.reduce((sum, e) => sum + e.qty, 0);
        if (opts.enforceCap && used + qty > this.bagCap) return false;
        const row = this.bag.find(e => e.itemId === itemId);
        if (row) row.qty += qty;
        else this.bag.push({ itemId, qty });
        return true;
    }

    async withdrawLockedFromStorage(itemId: string, qty = 1) {
        const row = this.storage.find(e => e.itemId === itemId);
        if (!row || row.lockedQty < qty) return false;
        row.lockedQty -= qty;
        await this.addToBag(itemId, qty);
        return true;
    }

    async normalizeStorageOverflow() {
        for (const row of this.storage) {
            row.qty += row.lockedQty;
            row.lockedQty = 0;
        }
    }

    /**
     * Mirrors SaveService.takeHomeItem: RESERVE the credit first, and only
     * then drop the layout.
     *
     * Deliberately not `bankToStorage` — that is the loot path, whose over-cap
     * surplus lands in the withdraw-only locked bin the placement debit cannot
     * reach. Returning false without writing the layout is what lets the editor
     * refuse a pick-up instead of taking a piece off the floor with nowhere to
     * put it.
     */
    async takeHomeItem(itemId: string, patch: Record<string, unknown>) {
        if (
            !(await this.storeGranted(itemId, 1)) &&
            !(await this.addToBag(itemId, 1, { enforceCap: true }))
        ) {
            return false;
        }
        await this.updateHome(patch);
        return true;
    }
}

/**
 * A pad we can press: the same `buttonEvents()` stream the real one emits,
 * and — importantly — the same dispatch rule, so a button registered by TWO
 * actions fires both of them here exactly as it does in the browser.
 */
export class FakeEditorPad {
    readonly events = new Subject<{ type: string; action: string; button: number }>();
    readonly registered = new Map<string, number[]>();
    /** The pad family a `lib-game-glyph` (the tab strip's cue) prints for. */
    readonly deviceFamily = signal<LibGamepadDeviceFamily>('xbox');

    registerAction(action: string, mapping: { gamepad?: { buttons?: number[] } }): void {
        this.registered.set(action, mapping.gamepad?.buttons ?? []);
    }

    unregisterAction(action: string): void {
        this.registered.delete(action);
    }

    buttonEvents() {
        return this.events.asObservable();
    }

    /** Press the button that is bound to `button`, as hardware would: down, then up. */
    press(button: number): void {
        this.hold(button);
        this.release(button);
    }

    /** Down only — and again, for the service's auto-repeat of a held button. */
    hold(button: number): void {
        for (const [action, buttons] of [...this.registered]) {
            if (buttons.includes(button)) this.events.next({ type: 'down', action, button });
        }
    }

    release(button: number): void {
        for (const [action, buttons] of [...this.registered]) {
            if (buttons.includes(button)) this.events.next({ type: 'up', action, button });
        }
    }
}
