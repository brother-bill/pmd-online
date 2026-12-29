/** One piece of the packs shown by itself, to be turned (`piece-preview-stage.ts`). Free of three.js. */

export interface PiecePreviewDeps {
    readonly canvas: HTMLCanvasElement;
    /** What is behind it, a color. */
    readonly backdrop: number;
    /** Nothing eases: Reduce motion. */
    readonly still: boolean;
    /** It cannot be drawn any more. */
    readonly onLost: (error: unknown) => void;
    readonly fetch?: typeof fetch;
}

export interface PiecePreviewStage {
    /** Fetch a piece and stand it there. False when something else was asked for meanwhile; throws when it did not come. */
    show(file: number, name: string): Promise<boolean>;
    turn(way: 1 | -1): void;
    drag(radians: number): void;
    resize(width: number, height: number, ratio: number): void;
    dispose(): void;
}

export type PiecePreviewStageFactory = (deps: PiecePreviewDeps) => PiecePreviewStage;
