import { Injectable } from '@angular/core';
import { environment } from '../../../environments/environment';

/**
 * Service to handle loading assets from either local or CDN sources
 * depending on the environment configuration.
 */
@Injectable({
    providedIn: 'root',
})
export class AssetService {
    private readonly assetBaseUrl: string;

    constructor() {
        this.assetBaseUrl = environment.assetBaseUrl;
    }

    getBaseUrl(): string {
        return this.assetBaseUrl || '';
    }

    /**
     * Get the full URL for any asset
     * @param path The relative path to the asset (e.g., 'sprites/0001/Walk-Anim.png')
     * @returns The complete URL to the asset
     */
    getAssetUrl(path: string): string {
        // Remove any leading slashes to ensure consistent path joining
        const cleanPath = path.replace(/^\/+/, '');

        if (this.assetBaseUrl) {
            // For R2/CDN - just join the base URL with the path
            return `${this.assetBaseUrl}/${cleanPath}`;
        }

        // Local development without a CDN
        return `/pmd-online/assets/${cleanPath}`;
    }
}
