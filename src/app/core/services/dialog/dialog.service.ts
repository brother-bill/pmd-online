import { Injectable, inject } from '@angular/core';
import type { DialogRef, DialogConfig } from '@angular/cdk/dialog';
import { Dialog } from '@angular/cdk/dialog';
import type { ComponentType } from '@angular/cdk/overlay';
import type { BasePortalOutlet } from '@angular/cdk/portal';

export interface PmdDialogOptions {
    /**
     * Opt out of the canvas-follow zoom (--ui-dialog-zoom) for legacy
     * screen-space dialogs that size themselves in real pixels — zooming
     * those pushes them off-screen. Defaults to scaled.
     */
    scaled?: boolean;
}

@Injectable({
    providedIn: 'root',
})
export class DialogService {
    private dialog = inject(Dialog);

    open<T, D = never>(
        component: ComponentType<T>,
        config?: DialogConfig<D, DialogRef<T, any>, BasePortalOutlet>,
        options?: PmdDialogOptions,
    ): DialogRef<T> {
        // Every game dialog pane zooms with the canvas via --ui-dialog-zoom
        // (see base-ui-overlay + .pmd-dialog-pane in styles.scss).
        const mergedConfig: DialogConfig<D, DialogRef<T, any>, BasePortalOutlet> = {
            ...config,
            panelClass: [
                ...(options?.scaled === false ? [] : ['pmd-dialog-pane']),
                ...(config?.panelClass ? [config.panelClass].flat() : []),
            ],
        };
        return this.dialog.open(component, mergedConfig);
    }
}
