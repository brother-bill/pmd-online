/** The two reads every 3D picture source makes: a JSON file and an image, each refused with its address. */

export async function fetchJson(url: string): Promise<unknown> {
    const response = await fetch(url);
    if (!response.ok) throw new Error(`fetch failed (${response.status}): ${url}`);
    return response.json();
}

export function loadImage(url: string): Promise<HTMLImageElement> {
    return new Promise((resolve, reject) => {
        const image = new Image();
        // The CDN serves access-control-allow-origin: *; without this the
        // image taints a canvas its pixels are read from and cannot upload.
        image.crossOrigin = 'anonymous';
        image.onload = () => resolve(image);
        image.onerror = () => reject(new Error(`image failed to load: ${url}`));
        image.src = url;
    });
}
