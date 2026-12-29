import type { BrowserContext } from '@playwright/test';

/**
 * Serve the e2e build with the bought art packs on, as players have them
 * (`environment.prod.ts`'s `packsUrl`): the build is made without them
 * (`environment.e2e.ts`), and this writes where they are into the one script
 * that says so. They are read on the page's own origin, where the asset
 * mirror answers for the CDN. After `mirrorAssets`, whose routes it goes
 * before.
 */
export async function serveWithPacks(context: BrowserContext, origin: string): Promise<void> {
    const scripts = new Map<string, Promise<string | null>>();
    await context.route(url => url.origin === origin && url.pathname.endsWith('.js'), async route => {
        const url = route.request().url();
        const read = scripts.get(url) ?? route.fetch().then(async response => {
            const text = response.ok() ? await response.text() : null;
            return text?.replace(/packsUrl:(""|''|``)/, `packsUrl:"${origin}/assets-local/packs/v1/"`) ?? null;
        });
        scripts.set(url, read);
        const body = await read;
        return body === null ? route.fallback() : route.fulfill({ body, contentType: 'text/javascript' });
    });
}
