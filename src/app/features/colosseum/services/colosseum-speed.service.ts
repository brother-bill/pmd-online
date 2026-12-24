import { Injectable, signal } from '@angular/core';
import { BALANCE } from '../../../shared/config/balance.config';
import type { ColosseumSpeed } from '../scenes/colosseum-presenter';

/** localStorage key for the bout speed the player picked on this device. */
export const COLOSSEUM_SPEED_STORAGE_KEY = 'pmd:colosseum-speed';

/** The speed a player who never pressed a speed button gets (owner 2026-12-22, doc 64 §2.4). */
const DEFAULT_SPEED = BALANCE.colosseumPresenter.soloSpeed as ColosseumSpeed;

/**
 * The speed the player's bouts play at (doc 64 §2.4): the last one they
 * picked on the scoreboard, remembered on this device (localStorage), as
 * the 2D/3D choice is (`Colosseum3dViewService`). Presentation only: it
 * never enters the save or the receipt.
 */
@Injectable({ providedIn: 'root' })
export class ColosseumSpeedService {
    private readonly _choice = signal<ColosseumSpeed>(readChoice());

    /** The stored pick, or the default until there is one. */
    readonly choice = this._choice.asReadonly();

    setChoice(speed: ColosseumSpeed): void {
        this._choice.set(speed);
        try {
            localStorage.setItem(COLOSSEUM_SPEED_STORAGE_KEY, String(speed));
        } catch {
            /* Storage blocked: the pick lasts for this session. */
        }
    }

    /** Forget the pick, as on a device that never made one (the e2e reset). */
    clearChoice(): void {
        this._choice.set(DEFAULT_SPEED);
        try {
            localStorage.removeItem(COLOSSEUM_SPEED_STORAGE_KEY);
        } catch {
            /* Storage blocked: the default still applies to this session. */
        }
    }
}

function readChoice(): ColosseumSpeed {
    try {
        const stored = localStorage.getItem(COLOSSEUM_SPEED_STORAGE_KEY);
        return stored === '1' || stored === '2' || stored === '3' ? (Number(stored) as ColosseumSpeed) : DEFAULT_SPEED;
    } catch {
        return DEFAULT_SPEED;
    }
}
