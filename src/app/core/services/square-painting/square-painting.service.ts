import { Injectable, computed, inject, signal } from '@angular/core';
import { DebugToolsService } from '../debug-tools/debug-tools.service';
import { AssetService } from '../asset.service';
import {
    SQUARE_V2_PAINTING,
    SQUARE_V2_PAINTING_ABOVE,
} from '../../../shared/config/square-painting.config';

const STORAGE_KEY = 'pmd:square-v2';

/**
 * Whether the square-v2 pair is on the CDN, as far as this session knows.
 *
 * `unknown` until something asked: the Settings row's probe or a square
 * entry that tried to load it. `missing` sticks for the session, so a square
 * entry never asks for a 404 twice; a reload asks again, which is how a pair
 * the operator uploads mid-session gets picked up.
 */
export type SquarePaintingAvailability = 'unknown' | 'available' | 'missing';

/**
 * Settings → Developer → "Native-density square" (owner, 2026-10-20).
 *
 * The choice between the shipped square (`5327.png`, 944×704) and the
 * native-density repaint (`square-v2`, the same layout at 1.5×, doc 42 §13).
 * Off by default, and the row exists only behind the developer-settings gate
 * (`DebugToolsService.canUseDevSettings`: `?dev` and an admin). A stored
 * "on" behind a closed gate is ignored rather than cleared, so an admin who
 * opens the game without `?dev` plays the square everybody plays, and gets
 * their preview back the next time they ask for it.
 *
 * Persisted per browser in localStorage, like `UiSettingsService`, under
 * its own key: this is not an interface setting and must never travel with
 * one. The square reads `wanted()` when it is entered, so a change applies
 * on the next entry (`HubWorldScene.resolveDescriptor`).
 */
@Injectable({ providedIn: 'root' })
export class SquarePaintingService {
    private readonly tools = inject(DebugToolsService);
    private readonly assets = inject(AssetService);

    private readonly _enabled = signal(readStored());
    private readonly _availability = signal<SquarePaintingAvailability>('unknown');
    private probing?: Promise<void>;

    /** The stored choice, whether or not the gate is open. */
    readonly enabled = this._enabled.asReadonly();
    readonly availability = this._availability.asReadonly();
    /** The pair is known to be absent: the row shows as unavailable. */
    readonly unavailable = computed(() => this._availability() === 'missing');

    /** Does the Settings row exist? `?dev` and an admin (or a dev build). */
    visible(): boolean {
        return this.tools.canUseDevSettings();
    }

    /** Should the square try the repaint on this entry? */
    wanted(): boolean {
        return this.visible() && this._enabled() && this._availability() !== 'missing';
    }

    setEnabled(value: boolean): void {
        this._enabled.set(value);
        try {
            if (value) localStorage.setItem(STORAGE_KEY, '1');
            else localStorage.removeItem(STORAGE_KEY);
        } catch {
            /* storage full/blocked — the choice stays session-only */
        }
    }

    /** What a square entry learned by loading the pair. */
    markAvailability(available: boolean): void {
        this._availability.set(available ? 'available' : 'missing');
    }

    /**
     * Ask the CDN whether both layers are there, once a session, so the row
     * can say "unavailable" before anybody turns it on. A HEAD per layer: a
     * 404 on either is `missing`. A request that never got an answer (offline,
     * a CORS refusal of HEAD) proves nothing and leaves `unknown`, and the
     * square's own load decides.
     */
    probe(): Promise<void> {
        if (this._availability() !== 'unknown') return Promise.resolve();
        this.probing ??= this.headBoth().finally(() => (this.probing = undefined));
        return this.probing;
    }

    private async headBoth(): Promise<void> {
        try {
            const answers = await Promise.all(
                [SQUARE_V2_PAINTING, SQUARE_V2_PAINTING_ABOVE].map(path =>
                    fetch(this.assets.getAssetUrl(path), { method: 'HEAD' }),
                ),
            );
            // A square entry may have answered while the probe was out.
            if (this._availability() !== 'unknown') return;
            this.markAvailability(answers.every(res => res.ok));
        } catch {
            /* no answer is not a 404 */
        }
    }
}

function readStored(): boolean {
    try {
        return localStorage.getItem(STORAGE_KEY) === '1';
    } catch {
        return false;
    }
}
