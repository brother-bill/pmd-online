import { Injectable, inject } from '@angular/core';
import type { DialogRef, DialogConfig } from '@angular/cdk/dialog';
import { Dialog } from '@angular/cdk/dialog';
import type { ComponentType } from '@angular/cdk/overlay';
import type { BasePortalOutlet } from '@angular/cdk/portal';

@Injectable({
    providedIn: 'root',
})
export class DialogService {
    private dialog = inject(Dialog);

    open<T, D = never>(
        component: ComponentType<T>,
        config?: DialogConfig<D, DialogRef<T, any>, BasePortalOutlet>,
    ): DialogRef<T> {
        // Every game dialog pane zooms with the canvas via --ui-dialog-zoom
        // (see base-ui-overlay + .pmd-dialog-pane in styles.scss).
        const mergedConfig: DialogConfig<D, DialogRef<T, any>, BasePortalOutlet> = {
            ...config,
            panelClass: [
                'pmd-dialog-pane',
                ...(config?.panelClass ? [config.panelClass].flat() : []),
            ],
        };
        return this.dialog.open(component, mergedConfig);
    }
}
