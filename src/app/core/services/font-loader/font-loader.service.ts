import { DOCUMENT } from '@angular/common';
import { Inject, Injectable } from '@angular/core';
import { BehaviorSubject } from 'rxjs';

@Injectable({ providedIn: 'root' })
export class FontLoaderService {
    private _loaded = new BehaviorSubject<boolean>(false);
    public readonly loaded$ = this._loaded.asObservable();

    constructor(@Inject(DOCUMENT) private document: Document) {}

    public loadFont(): void {
        if (!this.document.fonts) {
            console.warn(
                'Font Loading API not available, marking font as loaded',
            );
            this._loaded.next(true);
            return;
        }

        this.document.fonts
            .load('1em Pokemon-MD')
            .then(() => {
                if (!this.document.fonts.check('1em Pokemon-MD')) {
                    throw new Error('Font loaded but not available');
                }
                console.log('Font loaded successfully');
            })
            .catch(err => {
                console.error('Error loading font:', err);
            })
            .finally(() => {
                // Mark as loaded regardless of success or failure
                this._loaded.next(true);
            });
    }
}
