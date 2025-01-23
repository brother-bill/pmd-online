import { Inject, Injectable } from '@angular/core';
import { BehaviorSubject } from 'rxjs';
import { DOCUMENT } from '@angular/common';

type BorderStatus = 'loading' | 'loaded' | 'error';

export interface BorderState {
    status: BorderStatus;
    style: string | null; // the final CSS "url(...) / slice / stretch"
    error?: any; // if status = 'error'
}

@Injectable({ providedIn: 'root' })
export class UiOverlayAssetLoaderService {
    private _fontLoaded$ = new BehaviorSubject<boolean>(false);
    private _borderState$ = new BehaviorSubject<BorderState>({
        status: 'loading',
        style: null,
    });
    borderState$ = this._borderState$.asObservable();
    fontLoaded$ = this._fontLoaded$.asObservable();

    constructor(@Inject(DOCUMENT) private document: Document) {}

    // an attempt to load the font, load regardless of success
    public loadFont(): void {
        if (!this.document.fonts) {
            console.warn(
                'Font Loading API not available, marking font as loaded',
            );
            this._fontLoaded$.next(true);
            return;
        }

        this.document.fonts
            .load('1em Pokemon-MD')
            .then(() => {
                if (!this.document.fonts.check('1em Pokemon-MD')) {
                    throw new Error('Font loaded but not available');
                }
            })
            .catch(err => {
                console.error('Error loading font:', err);
            })
            .finally(() => this._fontLoaded$.next(true));
    }

    loadBorderImage(url: string): void {
        this._borderState$.next({ status: 'loading', style: null });

        const img = new Image();
        img.onload = () => {
            console.log('Border image loaded:', url);
            this._borderState$.next({
                status: 'loaded',
                style: `url('${url}') 8`,
            });
        };
        img.onerror = err => {
            console.warn('Failed to load border image:', err);
            this._borderState$.next({
                status: 'error',
                style: null,
                error: err,
            });
        };

        img.src = url;
    }
}
