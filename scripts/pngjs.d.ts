/** The part of pngjs (no bundled types) the TypeScript scripts use: whole-file sync decode and encode. */
declare module 'pngjs' {
    interface PNGImage {
        width: number;
        height: number;
        data: Buffer;
    }
    class PNG implements PNGImage {
        constructor(options?: { width?: number; height?: number });
        width: number;
        height: number;
        data: Buffer;
        static sync: {
            read(buffer: Buffer): PNGImage;
            write(png: PNGImage): Buffer;
        };
    }
    const pngjs: { PNG: typeof PNG };
    export default pngjs;
}
