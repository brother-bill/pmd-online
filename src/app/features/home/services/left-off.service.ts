import { Injectable } from '@angular/core';

/** Where the player was in a list, a tab or a room, for as long as the game is open: it opens there again (owner 2026-12-22). */
@Injectable({ providedIn: 'root' })
export class LeftOffService {
    private readonly places = new Map<string, unknown>();

    get<T>(key: string, otherwise: T): T {
        return this.places.has(key) ? (this.places.get(key) as T) : otherwise;
    }

    set(key: string, place: unknown): void {
        this.places.set(key, place);
    }
}
