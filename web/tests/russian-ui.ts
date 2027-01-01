import {
  test as base,
  type Browser,
  type BrowserContext,
  type BrowserContextOptions,
  type Page,
} from '@playwright/test';

// Opt in before the app reads its language, including on new tabs and alternate origins.
// Never undo a player's explicit selection on reload.
async function defaultToRussian(context: BrowserContext): Promise<void> {
  await context.addInitScript(() => {
    if (window !== window.top || !['http:', 'https:'].includes(location.protocol)) return;
    const key = 'geoaissr.uiLanguage';
    if (localStorage.getItem(key) === null) localStorage.setItem(key, 'ru');
  });
}

export const test = base.extend({
  context: async ({ context }, use) => {
    await defaultToRussian(context);
    await use(context);
  },
});

// A separate player created via browser.newContext/newPage bypasses the context fixture.
export async function ruContext(
  browser: Browser,
  options?: BrowserContextOptions,
): Promise<BrowserContext> {
  const context = await browser.newContext(options);
  await defaultToRussian(context);
  return context;
}

export async function ruPage(browser: Browser, options?: BrowserContextOptions): Promise<Page> {
  const page = await browser.newPage(options);
  await defaultToRussian(page.context());
  return page;
}
