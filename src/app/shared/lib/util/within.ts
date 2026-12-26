/** `answer`, or `late` once `waitMs` is up; an answer that lands after that is dropped. */
export async function within<T>(answer: Promise<T>, waitMs: number, late: T): Promise<T> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timedOut = new Promise<T>(resolve => {
        timer = setTimeout(() => resolve(late), waitMs);
    });
    try {
        return await Promise.race([answer, timedOut]);
    } finally {
        clearTimeout(timer);
    }
}
