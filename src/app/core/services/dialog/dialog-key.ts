import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import type { DialogConfig } from '@angular/cdk/dialog';
import type { BasePortalOutlet } from '@angular/cdk/portal';
import { InjectionToken, inject } from '@angular/core';
import type { Provider, Type } from '@angular/core';

/**
 * A dialog, named: what it is handed (`D`) and what it closes with (`R`).
 *
 * A feature opens another feature's dialog by its key
 * (`DialogService.openDialog(STORAGE_DIALOG, { data })`) and never imports
 * the component. The key and the types it carries live in the platform
 * (`core/dialogs/`); the component lives in its feature, names its key
 * (`static readonly dialogKey = STORAGE_DIALOG`) and reads its data and its
 * ref through it (`injectDialogData`, `injectDialogRef`), so the caller, the
 * key and the component cannot disagree about either type.
 *
 * The feature says which component the key is, next to the component:
 *
 * ```ts
 * export function provideStorageDialog(): Provider {
 *     return provideDialog(StorageDialogComponent);
 * }
 * ```
 *
 * and `app.config.ts` calls it (`shell/app-seams.spec.ts` fails if it does
 * not). Opening a key nobody registered throws, by name.
 *
 * A dialog opened only inside its own feature needs no key.
 */
export interface DialogKey<D = undefined, R = void> {
    readonly name: string;
    /** Never set. Carries `D` and `R` for the compiler. */
    readonly types?: { readonly data: D; readonly result: R };
}

export function dialogKey<D = undefined, R = void>(name: string): DialogKey<D, R> {
    return { name };
}

/** A dialog component that names its key. */
export type KeyedDialog<D, R> = Type<unknown> & { readonly dialogKey: DialogKey<D, R> };

/** What a caller may pass besides the data: the CDK's config, minus `data`. */
export type KeyedDialogConfig<D, R> = Omit<DialogConfig<D, DialogRef<R, unknown>, BasePortalOutlet>, 'data'> &
    (undefined extends D ? { data?: D } : { data: D });

/** `data` is required exactly when the key's `D` does not allow `undefined`. */
export type KeyedDialogArgs<D, R, Options> = undefined extends D
    ? [config?: KeyedDialogConfig<D, R>, options?: Options]
    : [config: KeyedDialogConfig<D, R>, options?: Options];

/** The config a dialog always opens with, under what the caller passes. */
export type KeyedDialogDefaults = Omit<DialogConfig<unknown, DialogRef<unknown, unknown>, BasePortalOutlet>, 'data'>;

export interface DialogRegistration {
    readonly key: DialogKey<unknown, unknown>;
    readonly component: Type<unknown>;
    readonly defaults?: KeyedDialogDefaults;
}

/** Every registered key. Filled by `provideDialog`. */
export const DIALOG_REGISTRATIONS = new InjectionToken<readonly DialogRegistration[]>('DIALOG_REGISTRATIONS');

/** This component is the dialog its `dialogKey` names. */
export function provideDialog<D, R>(component: KeyedDialog<D, R>, defaults?: KeyedDialogDefaults): Provider {
    const registration: DialogRegistration = {
        key: component.dialogKey as DialogKey<unknown, unknown>,
        component,
        defaults,
    };
    return { provide: DIALOG_REGISTRATIONS, multi: true, useValue: registration };
}

/**
 * The data this dialog was opened with, typed by its key. `null` when the
 * key allows opening without data and none was passed.
 */
export function injectDialogData<D, R>(
    _key: DialogKey<D, R>,
): undefined extends D ? Exclude<D, undefined> | null : D {
    return inject(DIALOG_DATA, { optional: true }) as undefined extends D ? Exclude<D, undefined> | null : D;
}

/** This dialog's ref, typed by what its key says it closes with. */
export function injectDialogRef<D, R>(_key: DialogKey<D, R>): DialogRef<R> {
    return inject<DialogRef<R>>(DialogRef);
}
