/**
 * What a page holds that a phone's browser counts against the tab, measured
 * from the outside (`perf/first-run-memory.spec.ts`).
 *
 * `installMemoryMeter` runs before any of the game's code (`addInitScript`)
 * and wraps the browser calls that allocate: every WebGL texture, buffer and
 * renderbuffer with its real size and the call that frees it, every 2D canvas,
 * every image element, every sound the Web Audio decoder hands back and every
 * media element. The game is not asked, so a texture the game forgot is still
 * counted. Objects are held weakly: what the garbage collector takes is gone
 * from the next reading.
 *
 * It closes over nothing: Playwright serializes it into the page.
 *
 * What the numbers are: bytes as the web API states them (width × height ×
 * bytes per pixel, plus a third for a mip chain). A driver may pad them, and
 * a decoded image is an upper bound (the browser may drop the pixels of one
 * it is not painting). They compare two builds; they are not an iPhone's
 * footprint.
 */
export interface MemoryReading {
    /** Live WebGL contexts (not lost, canvas not collected). */
    readonly contexts: number;
    readonly textures: number;
    readonly textureBytes: number;
    readonly bufferBytes: number;
    readonly renderbufferBytes: number;
    /** The contexts' own color and depth buffers, MSAA included. */
    readonly drawingBufferBytes: number;
    /** Every canvas with a 2D context still alive, on the page or off it. */
    readonly canvases: number;
    readonly canvasBytes: number;
    /** Every loaded image element still alive, decoded. */
    readonly images: number;
    readonly imageBytes: number;
    /** Sounds decoded to PCM and still alive. */
    readonly sounds: number;
    readonly soundBytes: number;
    /** Media elements still alive with a source. */
    readonly media: number;
    /** The largest total since the last `peak` reading, and where it stood. */
    readonly peakBytes: number;
    /** The biggest live canvases and textures, `WxH` with a count. */
    readonly largest: readonly string[];
}

export function installMemoryMeter(options: { gpuName: string }): void {
    interface Ledger { ref: WeakRef<WebGLRenderingContext>; textures: Map<object, Map<string, number>>; sizes: Map<object, string>;
        buffers: Map<object, number>; renderbuffers: Map<object, number>; bound: Map<string, object | null>; unit: number }
    const ledgers: Ledger[] = [];
    const canvases = new Set<WeakRef<HTMLCanvasElement | OffscreenCanvas>>();
    const images = new Set<WeakRef<HTMLImageElement>>();
    const sounds = new Set<WeakRef<AudioBuffer>>();
    const media = new Set<WeakRef<HTMLMediaElement>>();
    let peak = 0;

    const byContext = new WeakMap<object, Ledger>();
    const ledgerOf = (gl: WebGLRenderingContext): Ledger => {
        let ledger = byContext.get(gl);
        if (!ledger) {
            ledger = { ref: new WeakRef(gl), textures: new Map(), sizes: new Map(), buffers: new Map(), renderbuffers: new Map(), bound: new Map(), unit: 0 };
            byContext.set(gl, ledger);
            ledgers.push(ledger);
        }
        return ledger;
    };

    // ── WebGL ──
    const wrap = (proto: any, name: string, after: (gl: any, args: any[], result: any) => void) => {
        const original = proto[name];
        if (typeof original !== 'function') return;
        proto[name] = function (this: any, ...args: any[]) {
            const result = original.apply(this, args);
            try { after(this, args, result); } catch { /* the meter never breaks the game */ }
            return result;
        };
    };
    const HALF_FLOAT = 0x140b, FLOAT = 0x1406;
    const bytesPerPixel = (gl: any, internal: number, type?: number): number => {
        if (type === FLOAT || internal === gl.RGBA32F) return 16;
        if (type === HALF_FLOAT || internal === gl.RGBA16F || internal === gl.DEPTH32F_STENCIL8) return 8;
        if (internal === gl.R8 || internal === gl.ALPHA || internal === gl.LUMINANCE) return 1;
        return 4;
    };
    const target = (gl: any, raw: number) =>
        raw >= gl.TEXTURE_CUBE_MAP_POSITIVE_X && raw <= gl.TEXTURE_CUBE_MAP_NEGATIVE_Z ? gl.TEXTURE_CUBE_MAP : raw;
    const boundTexture = (gl: any, raw: number) => {
        const ledger = ledgerOf(gl);
        return { ledger, texture: ledger.bound.get(`${ledger.unit}:${target(gl, raw)}`) ?? null };
    };
    const setLevel = (gl: any, raw: number, level: number, width: number, height: number, bytes: number) => {
        const { ledger, texture } = boundTexture(gl, raw);
        if (!texture) return;
        const levels = ledger.textures.get(texture) ?? new Map<string, number>();
        levels.set(`${raw}:${level}`, bytes);
        ledger.textures.set(texture, levels);
        if (level === 0) ledger.sizes.set(texture, `${width}x${height}`);
    };
    const sourceSize = (source: any): [number, number] =>
        [source?.naturalWidth || source?.videoWidth || source?.displayWidth || source?.width || 0,
            source?.naturalHeight || source?.videoHeight || source?.displayHeight || source?.height || 0];
    for (const type of [window.WebGLRenderingContext, window.WebGL2RenderingContext]) {
        const proto = type?.prototype as any;
        if (!proto) continue;
        wrap(proto, 'activeTexture', (gl, [unit]) => { ledgerOf(gl).unit = unit - gl.TEXTURE0; });
        wrap(proto, 'bindTexture', (gl, [raw, texture]) => { const l = ledgerOf(gl); l.bound.set(`${l.unit}:${raw}`, texture); });
        wrap(proto, 'texImage2D', (gl, args) => {
            const [raw, level, internal] = args;
            const sized = args.length >= 8;
            const [width, height] = sized ? [args[3], args[4]] : sourceSize(args[5]);
            setLevel(gl, raw, level, width, height, width * height * bytesPerPixel(gl, internal, sized ? args[7] : args[4]));
        });
        wrap(proto, 'compressedTexImage2D', (gl, [raw, level, , width, height, , data]) =>
            setLevel(gl, raw, level, width, height, typeof data === 'number' ? data : data?.byteLength ?? 0));
        const storage = (gl: any, raw: number, levels: number, internal: number, width: number, height: number, depth: number) => {
            for (let level = 0; level < levels; level++) {
                const w = Math.max(1, width >> level), h = Math.max(1, height >> level);
                setLevel(gl, raw, level, w, h, w * h * depth * bytesPerPixel(gl, internal));
            }
        };
        wrap(proto, 'texStorage2D', (gl, [raw, levels, internal, width, height]) =>
            storage(gl, raw, levels, internal, width, height, raw === gl.TEXTURE_CUBE_MAP ? 6 : 1));
        wrap(proto, 'texStorage3D', (gl, [raw, levels, internal, width, height, depth]) =>
            storage(gl, raw, levels, internal, width, height, depth));
        wrap(proto, 'generateMipmap', (gl, [raw]) => {
            const { ledger, texture } = boundTexture(gl, raw);
            const levels = texture && ledger.textures.get(texture);
            if (!levels) return;
            let base = 0;
            for (const [key, bytes] of levels) if (key.endsWith(':0')) base += bytes;
            for (const key of [...levels.keys()]) if (!key.endsWith(':0')) levels.delete(key);
            levels.set('mips:1', base / 3);
        });
        wrap(proto, 'deleteTexture', (gl, [texture]) => { const l = ledgerOf(gl); l.textures.delete(texture); l.sizes.delete(texture); });
        wrap(proto, 'bindBuffer', (gl, [raw, buffer]) => ledgerOf(gl).bound.set(`b:${raw}`, buffer));
        wrap(proto, 'bufferData', (gl, [raw, data]) => {
            const ledger = ledgerOf(gl);
            const buffer = ledger.bound.get(`b:${raw}`);
            if (buffer) ledger.buffers.set(buffer, typeof data === 'number' ? data : data?.byteLength ?? 0);
        });
        wrap(proto, 'deleteBuffer', (gl, [buffer]) => ledgerOf(gl).buffers.delete(buffer));
        wrap(proto, 'bindRenderbuffer', (gl, [, buffer]) => ledgerOf(gl).bound.set('r', buffer));
        const renderbuffer = (gl: any, samples: number, internal: number, width: number, height: number) => {
            const ledger = ledgerOf(gl);
            const buffer = ledger.bound.get('r');
            if (buffer) ledger.renderbuffers.set(buffer, width * height * bytesPerPixel(gl, internal) * Math.max(1, samples));
        };
        wrap(proto, 'renderbufferStorage', (gl, [, internal, width, height]) => renderbuffer(gl, 1, internal, width, height));
        wrap(proto, 'renderbufferStorageMultisample', (gl, [, samples, internal, width, height]) => renderbuffer(gl, samples, internal, width, height));
        wrap(proto, 'deleteRenderbuffer', (gl, [buffer]) => ledgerOf(gl).renderbuffers.delete(buffer));
        // The phone's GPU by name, so the game picks the phone's settings, not
        // the ones it keeps for a software renderer.
        const getParameter = proto.getParameter;
        proto.getParameter = function (this: any, name: number) {
            if (name === 0x9246) return options.gpuName;
            if (name === 0x9245) return 'Apple Inc.';
            return getParameter.call(this, name);
        };
    }

    // ── canvases, images, sounds, media ──
    const track = (element: any) => {
        if (element instanceof HTMLImageElement) images.add(new WeakRef(element));
        else if (element instanceof HTMLMediaElement) media.add(new WeakRef(element));
        return element;
    };
    for (const name of ['createElement', 'createElementNS'] as const) {
        const original = document[name] as any;
        (document as any)[name] = function (this: Document, ...args: any[]) { return track(original.apply(this, args)); };
    }
    for (const name of ['Image', 'Audio'] as const) {
        const Original = (window as any)[name];
        (window as any)[name] = new Proxy(Original, { construct: (ctor, args) => track(new ctor(...args)) });
    }
    const drawn = new WeakSet<object>();
    for (const type of [window.HTMLCanvasElement, window.OffscreenCanvas]) {
        const proto = type?.prototype as any;
        if (!proto) continue;
        const original = proto.getContext;
        proto.getContext = function (this: any, kind: string, ...rest: any[]) {
            const context = original.call(this, kind, ...rest);
            if (context && !drawn.has(this)) {
                drawn.add(this);
                if (kind === '2d') canvases.add(new WeakRef(this));
                else if (String(kind).startsWith('webgl')) ledgerOf(context);
            }
            return context;
        };
    }
    const decode = BaseAudioContext.prototype.decodeAudioData;
    BaseAudioContext.prototype.decodeAudioData = function (this: BaseAudioContext, data: ArrayBuffer, ok?: any, fail?: any) {
        const keep = (buffer: AudioBuffer) => { sounds.add(new WeakRef(buffer)); return buffer; };
        const result = decode.call(this, data, ok ? (buffer: AudioBuffer) => ok(keep(buffer)) : undefined, fail);
        return ok ? result : result?.then(keep);
    };

    // ── reading ──
    const alive = <T extends object>(set: Set<WeakRef<T>>): T[] => {
        const list: T[] = [];
        for (const ref of set) { const value = ref.deref(); if (value) list.push(value); else set.delete(ref); }
        return list;
    };
    const sum = (values: Iterable<number>) => { let total = 0; for (const value of values) total += value; return total; };
    const read = () => {
        const tally = new Map<string, number>();
        const count = (label: string) => tally.set(label, (tally.get(label) ?? 0) + 1);
        const out = { contexts: 0, textures: 0, textureBytes: 0, bufferBytes: 0, renderbufferBytes: 0, drawingBufferBytes: 0,
            canvases: 0, canvasBytes: 0, images: 0, imageBytes: 0, sounds: 0, soundBytes: 0, media: 0 };
        for (const ledger of ledgers) {
            const gl = ledger.ref.deref();
            if (!gl || gl.isContextLost()) {
                // A lost context has given everything back, and its handles must go from here too: each one
                // holds its context, that its canvas, and that the whole 3D view the canvas belonged to.
                for (const held of [ledger.textures, ledger.sizes, ledger.buffers, ledger.renderbuffers, ledger.bound]) held.clear();
                continue;
            }
            out.contexts++;
            for (const [texture, levels] of ledger.textures) {
                out.textures++;
                out.textureBytes += sum(levels.values());
                count(`texture ${ledger.sizes.get(texture)}`);
            }
            out.bufferBytes += sum(ledger.buffers.values());
            out.renderbufferBytes += sum(ledger.renderbuffers.values());
            const samples = gl.getContextAttributes()?.antialias ? 4 : 1;
            out.drawingBufferBytes += gl.drawingBufferWidth * gl.drawingBufferHeight * (8 * samples + 4);
        }
        for (const canvas of alive(canvases)) { out.canvases++; out.canvasBytes += canvas.width * canvas.height * 4; count(`canvas ${canvas.width}x${canvas.height}`); }
        for (const image of alive(images)) {
            if (!image.complete || !image.naturalWidth) continue;
            out.images++;
            out.imageBytes += image.naturalWidth * image.naturalHeight * 4;
            count(`image ${image.naturalWidth}x${image.naturalHeight}`);
        }
        for (const sound of alive(sounds)) { out.sounds++; out.soundBytes += sound.length * sound.numberOfChannels * 4; }
        for (const element of alive(media)) if (element.currentSrc) out.media++;
        return { out, tally };
    };
    const total = (r: ReturnType<typeof read>['out']) => r.textureBytes + r.bufferBytes + r.renderbufferBytes + r.drawingBufferBytes +
        r.canvasBytes + r.imageBytes + r.soundBytes;
    setInterval(() => { peak = Math.max(peak, total(read().out)); }, 200);
    (window as any).__memoryMeter = (): MemoryReading => {
        const { out, tally } = read();
        const area = (label: string) => { const [w, h] = label.split(' ')[1].split('x').map(Number); return w * h * tally.get(label)!; };
        const largest = [...tally.keys()].sort((a, b) => area(b) - area(a)).slice(0, 14)
            .map(label => `${tally.get(label)} × ${label} = ${(area(label) * 4 / 2 ** 20).toFixed(1)} MiB`);
        const reading = { ...out, peakBytes: Math.max(peak, total(out)), largest };
        peak = 0;
        return reading;
    };
}

/** In the page (`addInitScript`): WebGL draw calls do nothing while `__skipDraws` is set. A draw allocates nothing, and software GL takes seconds over one. */
export function skipDraws(): void {
    for (const type of [window.WebGLRenderingContext, window.WebGL2RenderingContext]) {
        const proto = type?.prototype as any;
        for (const name of ['drawArrays', 'drawElements', 'drawArraysInstanced', 'drawElementsInstanced']) {
            const draw = proto?.[name];
            if (typeof draw !== 'function') continue;
            proto[name] = function (this: unknown, ...args: unknown[]) { if (!(window as any).__skipDraws) draw.apply(this, args); };
        }
    }
}
