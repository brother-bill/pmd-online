/** Frame.destroy() nulls data and source; the Animation can still hold it. */
interface AnimationFrames {
    frames: { frame?: { data?: unknown; source: unknown } | null }[];
}

/** Registration alone does not prove that Phaser can read realWidth safely. */
export function hasLiveAnimationFrames(animation: AnimationFrames | undefined | null): boolean {
    return !!animation?.frames.length && animation.frames.every(
        frame => hasLiveTextureFrame(frame.frame),
    );
}


/** The selected frame can outlive its atlas too; Phaser's types omit data. */
export function hasLiveTextureFrame(frame: unknown): boolean {
    return !!frame && typeof frame === 'object' &&
        'data' in frame && !!frame.data && 'source' in frame && !!frame.source;
}
