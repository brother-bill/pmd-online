import { InjectionToken } from '@angular/core';
import type { ComponentType } from '@angular/cdk/overlay';

/**
 * How a dialog says it is ONLY a server feature: the Trade Post, the gift
 * mailbox, home visits, parties. `DialogService.open` reads it, and in a
 * build with no server (`ONLINE_FEATURES` false) opens the
 * {@link ONLINE_UNAVAILABLE_DIALOG} in its place, titled with `titleKey`, so
 * the online dialog is never even built and asks nothing.
 *
 * A dialog that is partly local (the bulletin board, the Kecleon shop,
 * storage) is not marked: it shows `app-online-unavailable` in its online
 * part instead.
 */
export interface OnlineOnlyDialog {
    readonly onlineOnly: { readonly titleKey: string };
}

/** The mark on `component`, or null when it has none. */
export function onlineOnlyMark(component: unknown): OnlineOnlyDialog['onlineOnly'] | null {
    const mark = (component as Partial<OnlineOnlyDialog> | null | undefined)?.onlineOnly;
    return mark && typeof mark.titleKey === 'string' ? mark : null;
}

/** What the stand-in is opened with. */
export interface OnlineUnavailableDialogData {
    /** The feature's own title (`story.market.title`), so the player sees what they opened. */
    titleKey: string;
}

/**
 * The stand-in dialog (`OnlineUnavailableDialogComponent`), provided by
 * `provideOnlineUnavailableDialog()` in `app.config.ts`: a token so this
 * service does not import a component that imports the dialog frame. With
 * none provided, a marked dialog opens as itself.
 */
export const ONLINE_UNAVAILABLE_DIALOG = new InjectionToken<ComponentType<unknown> | null>('ONLINE_UNAVAILABLE_DIALOG', {
    providedIn: 'root',
    factory: () => null,
});
