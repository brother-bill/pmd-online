import { Injectable, inject } from '@angular/core';
import { BehaviorSubject } from 'rxjs';
import { DOCUMENT } from '@angular/common';
import { AssetService } from '../asset.service';

type BorderStatus = 'loading' | 'loaded' | 'error';
type CursorStatus = 'loading' | 'loaded' | 'error';

export interface BorderState {
    status: BorderStatus;
    style: string | null; // the final CSS "url(...) / slice / stretch"
    error?: any; // if status = 'error'
}

export interface CursorState {
    status: CursorStatus;
    url: string | null; // the full url to the cursor image
    error?: any; // if status = 'error'
}

@Injectable({ providedIn: 'root' })
export class UiOverlayAssetLoaderService {
    private document = inject<Document>(DOCUMENT);
    private assetService = inject(AssetService);

    private _fontLoaded$ = new BehaviorSubject<boolean>(false);
    private _borderState$ = new BehaviorSubject<BorderState>({
        status: 'loading',
        style: null,
    });
    private _cursorState$ = new BehaviorSubject<CursorState>({
        status: 'loading',
        url: null,
    });

    borderState$ = this._borderState$.asObservable();
    cursorState$ = this._cursorState$.asObservable();
    fontLoaded$ = this._fontLoaded$.asObservable();

    // an attempt to load the font, load regardless of success
    public loadFont(): void {
        if (!this.document.fonts) {
            console.warn('Font Loading API not available, marking font as loaded');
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
            .catch(error => {
                console.error('Error loading font:', error);
            })
            .finally(() => this._fontLoaded$.next(true));
    }

    /**
     * Load the border image using a direct URL
     * @param url The full URL to the border image
     */
    loadBorderImage(url: string): void {
        this._borderState$.next({ status: 'loading', style: null });
        const img = new Image();
        img.onload = () => {
            const style = `url('${url}') 8`;
            // Root var: every dialog panel wears the same retro border as
            // the main-menu boxes (styles.scss border-image rules)
            document.documentElement.style.setProperty('--pmd-menu-border', style);
            this._borderState$.next({
                status: 'loaded',
                style,
            });
        };
        img.onerror = error => {
            console.warn('Failed to load border image:', error);
            this._borderState$.next({
                status: 'error',
                style: null,
                error,
            });
        };
        img.src = url;
    }

    /**
     * Load the border image using AssetService to resolve the correct URL
     * @param path The asset path relative to assets folder
     */
    loadBorderImageFromPath(path: string): void {
        const url = this.assetService.getAssetUrl(path);
        this.loadBorderImage(url);
    }

    /**
     * Load the cursor image using AssetService to resolve the correct URL
     * @param path The asset path relative to assets folder (e.g., 'ui/Cursor.png')
     */
    loadCursorImage(path: string): void {
        this._cursorState$.next({ status: 'loading', url: null });

        const url = this.assetService.getAssetUrl(path);
        document.documentElement.style.setProperty('--cursor-bg-image', `url('${url}')`);

        const img = new Image();

        img.onload = () => {
            this._cursorState$.next({
                status: 'loaded',
                url: url,
            });
        };

        img.onerror = error => {
            console.warn('Failed to load cursor image:', error);
            this._cursorState$.next({
                status: 'error',
                url: null,
                error,
            });
        };

        img.src = url;
    }
}
