import { Injectable } from '@angular/core';
import { Dialog, DialogRef, DialogConfig } from '@angular/cdk/dialog';
import { ComponentType } from '@angular/cdk/overlay';
import { BasePortalOutlet } from '@angular/cdk/portal';

@Injectable({
    providedIn: 'root',
})
export class DialogService {
    constructor(private dialog: Dialog) {}

    open<T, D = never>(
        component: ComponentType<T>,
        config?: DialogConfig<D, DialogRef<T, any>, BasePortalOutlet>,
    ): DialogRef<T> {
        return this.dialog.open(component, config);
    }
}
