import { InjectionToken, type Provider } from '@angular/core';

import { ChatService } from './chat.service';

/**
 * The way into chat from the dungeon Menu.
 *
 * Alone on a floor on a touch screen the chat panel is the dungeon log only
 * (`ChatWidgetComponent.soloLog`), so the Menu lists a Chat row instead. The
 * menu injects this, not `ChatService`, which is the session, the save and
 * the friends list behind it. Without `provideFloorChat()` there is no chat
 * to open, which is what a menu's spec wants.
 */
export interface FloorChat {
    /** The Menu should list the row now. */
    menuOffered(): boolean;
    /** Lines said since the chat was last open. */
    unread(): number;
    /** Open the whole chat. The Menu must be closed first. */
    openComposer(): void;
}

const NO_CHAT: FloorChat = { menuOffered: () => false, unread: () => 0, openComposer: () => undefined };

export const FLOOR_CHAT = new InjectionToken<FloorChat>('FLOOR_CHAT', {
    providedIn: 'root',
    factory: () => NO_CHAT,
});

/** The live chat's. Provided once, in `app.config.ts`. */
export function provideFloorChat(): Provider {
    return { provide: FLOOR_CHAT, useExisting: ChatService };
}
