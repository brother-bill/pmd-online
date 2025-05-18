import { Injectable } from '@angular/core';
import { environment } from '../../../environments/environment';

/**
 * Service to handle loading assets from either local or CDN sources
 * depending on the environment configuration.
 */
@Injectable({
  providedIn: 'root'
})
export class AssetService {
  private readonly assetBaseUrl: string;

  constructor() {
    this.assetBaseUrl = environment.assetBaseUrl;
  }

  /**
   * Get the full URL for any asset
   * @param path The relative path to the asset (e.g., 'sprites/0001/Walk-Anim.png')
   * @returns The complete URL to the asset
   */
  getAssetUrl(path: string): string {
    // Remove any leading slashes or 'assets/' prefix to ensure consistent path joining
    const cleanPath = path.replace(/^\/+/, '').replace(/^assets\//, '');
    
    if (this.assetBaseUrl) {
      return `${this.assetBaseUrl}/assets/${cleanPath}`;
    }
    
    // Local development without a CDN
    return `assets/${cleanPath}`;
  }

  /**
   * Get the full URL for a PMD Online specific asset
   * @param path The relative path to the asset (e.g., 'ui/menu-border/MenuBorder-0.png')
   * @returns The complete URL to the asset
   */
  getPmdOnlineAssetUrl(path: string): string {
    // Remove any leading slashes and 'pmd-online/assets/' prefix if present
    const cleanPath = path.replace(/^\/+/, '').replace(/^pmd-online\/assets\//, '');
    
    if (this.assetBaseUrl) {
      return `${this.assetBaseUrl}/pmd-online/assets/${cleanPath}`;
    }
    
    // Local development without a CDN
    return `/pmd-online/assets/${cleanPath}`;
  }
} 