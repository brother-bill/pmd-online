/** Frame.destroy() nulls data and source; the Animation can still hold it. */
interface AnimationFrames {
    frames: { frame?: { data?: unknown; source: unknown } | null }[];
}

/** Registration alone does not prove that Phaser can read realWidth safely. */
export function hasLiveAnimationFrames(animation: AnimationFrames | undefined | null): boolean {
    return !!animation?.frames.length && animation.frames.every(
        frame => !!frame.frame?.data && !!frame.frame.source,
    );
}
