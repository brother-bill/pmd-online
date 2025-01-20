import { Injectable, Inject } from '@angular/core';
import { DOCUMENT } from '@angular/common';
import { BehaviorSubject, Observable } from 'rxjs';

@Injectable({
    providedIn: 'root',
})
export class FontLoaderService {
    private fontLoaded = new BehaviorSubject<boolean>(false);
    private readonly FONT_FAMILY = 'Pokemon-MD';

    constructor(@Inject(DOCUMENT) private document: Document) {
        this.loadFont();
    }

    private loadFont(): void {
        if (!this.document.fonts) {
            console.warn(
                'Font Loading API not available, marking font as loaded',
            );
            this.fontLoaded.next(true);
            return;
        }

        this.document.fonts
            .load(`1em ${this.FONT_FAMILY}`)
            .then(() => {
                if (!this.document.fonts.check(`1em ${this.FONT_FAMILY}`)) {
                    throw new Error('Font loaded but not available');
                }
                console.log('Font loaded successfully');
            })
            .catch(err => {
                console.error('Error loading font:', err);
            })
            .finally(() => {
                this.fontLoaded.next(true);
            });
    }

    getFontLoaded(): Observable<boolean> {
        return this.fontLoaded.asObservable();
    }
}
