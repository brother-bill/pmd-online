import { GAME_HEIGHT, gameWidthForViewport } from '../app/core/components/phaser-game/game-aspect';
import { backingStoreFor, type RenderScale } from '../app/shared/lib/canvas-text/device-pixel-canvas';

/**
 * The screens a Friend Area's zoom is chosen for (#4613 item 1), each as the
 * game sees it: the camera size `gameWidthForViewport` gives the viewport,
 * and the render scale `installDevicePixelCanvas` gives the canvas's device
 * box (`backingStoreFor`). The canvas box is Phaser FIT's: the game scaled
 * to fit the viewport, which on an upright phone is the full width over the
 * control deck.
 */
export interface FriendAreaScreen {
    readonly name: string;
    /** The viewport, CSS px. */
    readonly css: { readonly width: number; readonly height: number };
    readonly dpr: number;
    /** A touch device: the game's aspect is the long side over the short. */
    readonly touch: boolean;
}

export const FRIEND_AREA_SCREENS: readonly FriendAreaScreen[] = [
    { name: '1920×1080 DPR 1', css: { width: 1920, height: 1080 }, dpr: 1, touch: false },
    { name: '2560×1440 DPR 1', css: { width: 2560, height: 1440 }, dpr: 1, touch: false },
    { name: '1366×768 DPR 1', css: { width: 1366, height: 768 }, dpr: 1, touch: false },
    { name: '1280×720 DPR 1', css: { width: 1280, height: 720 }, dpr: 1, touch: false },
    { name: '390×844 DPR 3 portrait', css: { width: 390, height: 844 }, dpr: 3, touch: true },
    { name: '844×390 DPR 3 landscape', css: { width: 844, height: 390 }, dpr: 3, touch: true },
];

export interface ScreenGame {
    /** The main camera's size, game px. */
    readonly view: { readonly width: number; readonly height: number };
    /** Device px per game px (`renderScaleOf`). */
    readonly renderScale: RenderScale;
    /** CSS px per game px. */
    readonly cssPerGame: number;
}

/** What `screen` gives the game: its camera and its render scale. */
export function screenGame(screen: FriendAreaScreen): ScreenGame {
    const width = gameWidthForViewport(screen.css.width, screen.css.height, screen.touch);
    const cssPerGame = Math.min(screen.css.width / width, screen.css.height / GAME_HEIGHT);
    const store = backingStoreFor(
        width, GAME_HEIGHT,
        Math.round(width * cssPerGame * screen.dpr), Math.round(GAME_HEIGHT * cssPerGame * screen.dpr),
    );
    return { view: { width, height: GAME_HEIGHT }, renderScale: store.scale, cssPerGame };
}
