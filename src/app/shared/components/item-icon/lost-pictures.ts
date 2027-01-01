import { Injectable, signal } from '@angular/core';
import { hasItemIcon } from '../../lib/items/item-icon';

/**
 * The pictures that did not load, by the id they were asked for.
 *
 * One for each open dialog (`DialogService.open` provides it), so a tile, the
 * pane beside it and a row drawn again later all show the stand-in at once,
 * and opening the dialog again asks for the picture again. An item's icon
 * keeps it by itself (`app-item-icon standIn`, `appPmdItemTile`); a component
 * reads it only when it chooses between kinds of picture.
 */
@Injectable({ providedIn: 'root' })
export class LostPictures {
    private readonly ids = signal<ReadonlySet<string>>(new Set());

    has(id: string): boolean {
        return this.ids().has(id);
    }

    /** Has this item an icon that loads, as far as is known? */
    showsIcon(itemId: string): boolean {
        return hasItemIcon(itemId) && !this.has(itemId);
    }

    add(id: string): void {
        this.ids.update(ids => new Set(ids).add(id));
    }
}
