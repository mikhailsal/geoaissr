import { expect, test } from '@playwright/test';
import { startIsolatedFakeServer } from './helpers';
import { openBotWardrobe } from './lobby-navigation';

for (const mode of ['software', 'webgl']) {
  test('capture poncho views with ' + mode, async ({ browser }) => {
    const server = await startIsolatedFakeServer({ seedBot: true });
    const page = await browser.newPage({ reducedMotion: 'reduce' });
    try {
      // Exercise both renderers on the CI runner, including WebGL via SwiftShader.
      await page.addInitScript((renderer) => {
        Object.defineProperty(window, 'OffscreenCanvas', { value: undefined });
        const get = HTMLCanvasElement.prototype.getContext;
        Object.defineProperty(HTMLCanvasElement.prototype, 'getContext', {
          value(this: HTMLCanvasElement, kind: string, options: WebGLContextAttributes) {
            if (kind !== 'webgl2') return get.call(this, kind, options);
            if (renderer === 'software') return null;
            const gl = get.call(this, kind, { ...options, failIfMajorPerformanceCaveat: false });
            if (gl instanceof WebGL2RenderingContext) {
              const ext = gl.getExtension.bind(gl);
              gl.getExtension = (id: string) =>
                id === 'WEBGL_debug_renderer_info' ? null : ext(id);
            }
            return gl;
          },
        });
      }, mode);
      await page.goto(server.hostUrl);
      await page.getByLabel('Ваше имя').fill('Луна');
      await page.getByRole('button', { name: 'Войти', exact: true }).click();
      await page.getByRole('button', { name: 'Понятно', exact: true }).click();
      await openBotWardrobe(page, 'Клод');
      const dialog = page.getByRole('dialog');
      for (const name of ['Одежда', 'Верх', 'Пончо'])
        await dialog.getByRole('button', { name, exact: true }).click();
      for (const view of ['preview', 'lobby']) {
        const scope =
          view === 'preview' ? dialog : page.getByRole('article', { name: 'Клод', exact: true });
        const canvas = scope.locator('[data-avatar-outfit="poncho"] canvas');
        await expect(canvas).toHaveAttribute('data-avatar-renderer', mode);
        const turn = scope.getByRole('button', { name: 'Повернуть на 360°: Клод' });
        for (let i = 0; i < 4; i++) await turn.press('ArrowRight');
        const frame = await canvas.screenshot();
        const bytes = frame.toString('base64');
        for (let i = 0; i < bytes.length; i += 4000)
          console.log('PONCHO-' + mode + '-' + view + ' ' + bytes.slice(i, i + 4000));
        if (view === 'preview')
          await dialog.getByRole('button', { name: 'Сохранить образ' }).click();
      }
    } finally {
      await page.close();
      await server.stop();
    }
  });
}
