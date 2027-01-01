import { expect, type Page } from '@playwright/test';
import { test, ruPage } from './russian-ui';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { createServer } from 'vite';

const fixture = `<script>
  import RoundCamera from '../components/RoundCamera.svelte';
  import PanoView from '../components/PanoView.svelte';
  import NmpzView from '../components/NmpzView.svelte';
  const params = new URLSearchParams(window.location.search);
  const fixed = params.has('fixed');
  let ready = $state('pending');
  let round = $state(1);
  let show = $state(true);
  let move = $state(new URLSearchParams(window.location.search).get('movement') !== 'off');
  let match = $state(1);
  const panoId = $derived(match === 1 ? String(round) : [match, round].join('-'));
  let covered = $state(true);
  let heading = $state(0);
  const scene = $derived(params.has('locked')
    ? { nmpzFrame: { panoramaId: 'requested', heading: 137, width: 640, height: 360, url: '/fallback.png' } }
    : { panoId: round === 1 ? 'requested' : 'next' });
  const view = $derived({
    matchId: 'interactive', gen: 7, roundNumber: round + 1, viewerId: 'host', fakeMode: false, moveEnabled: true,
    ...(covered ? { phase: 'ROUND_LOADING', loading: scene } : { phase: 'ROUND_ACTIVE', active: scene }),
  });
  const receipts = [];
  function record(opening) {
    const host = document.querySelector('[data-testid="google-panorama"]');
    const { pano, pov, zoom } = host.dataset;
    receipts.push({ opening, pano, pov: JSON.parse(pov), zoom: Number(zoom), covered: !!host.closest('[inert]') });
    document.body.dataset.receipts = JSON.stringify(receipts);
  }
</script>
<button style="position:relative;z-index:2" onclick={() => { round += 1; }}>Next round</button>
<button onclick={() => { show = !show; }}>Toggle panorama</button>
<button onclick={() => { move = !move; }}>Toggle movement</button>
{#if !show}
  <button onclick={() => { match += 1; round = 1; show = true; }}>Start new match</button>
{/if}
{#if params.has('opening')}
  <button onclick={() => { covered = false; }}>Uncover</button>
  <div style="width:640px;height:360px">
    {#key round}
      <RoundCamera {view} {covered} preloadAllowed={covered} bind:heading browserMapsKey="fixture"
        onPanoLoaded={(_, counted) => { document.body.dataset.counted = String(counted); }}
        onClientError={() => {}} onViewRendered={record} />
    {/key}
  </div>
{:else if show && fixed}
  {#key round}
    <NmpzView frame={{ panoramaId: panoId, heading: 137, width: 640, height: 360, displaySize: { width: 1152, height: 648 }, url: '/fallback.png' }}
      browserMapsKey="fixture" covered={false} onReady={(counted) => { ready = counted ? 'HD' : 'JPEG'; }} />
  {/key}
  <output data-testid="frame-ready" style="position:relative; pointer-events:none">{ready}</output>
{:else if show}
  <PanoView fakeMode={false} browserMapsKey="fixture" {panoId}
    fakeSceneIndex={0} roundNumber={round} moveEnabled={move}
    onPanoLoaded={() => {}} onClientError={() => {}} />
{/if}`;

const testPanorama = test.extend<{ fixtureUrl: string }>({
  fixtureUrl: async ({ page: _page }, use) => {
    const temp = mkdtempSync(path.resolve('web/src/pano-options-fixture-'));
    writeFileSync(path.join(temp, 'Fixture.svelte'), fixture);
    writeFileSync(
      path.join(temp, 'entry.js'),
      "import { mount } from 'svelte'; import Component from './Fixture.svelte'; import { installStreetViewFixture } from '../../tests/street-view-sdk-fixture.ts'; installStreetViewFixture(); mount(Component, { target: document.body });",
    );
    writeFileSync(
      path.join(temp, 'index.html'),
      '<!doctype html><html><body><script type="module" src="./entry.js"></script></body></html>',
    );
    const server = await createServer({
      configFile: path.resolve('vite.config.ts'),
      cacheDir: path.join(temp, '.vite-cache'),
      optimizeDeps: { entries: [path.join(temp, 'index.html')] },
      server: { port: 0, proxy: {} },
    });
    try {
      await server.listen();
      const address = server.httpServer?.address();
      if (!address || typeof address === 'string') throw new Error('Missing Vite address');
      await use(`http://localhost:${address.port}/src/${path.basename(temp)}/index.html`);
    } finally {
      await server.close();
      rmSync(temp, { recursive: true, force: true });
    }
  },
});

// Regression: ISSUE-001 — repeated SDK option updates retain browser resources.
// Found by /qa on 2026-12-06.
// Value: protects=one-time controls, host resize on reattachment and update-on-change movement;
// fails_when=rounds reapply options or replace the existing viewer;
// why_new=pano-reset covers camera but mocks the whole loader; seam=none; no_claim=SDK memory behavior.
testPanorama(
  'Google panorama keeps its controls through rounds and updates movement on change',
  async ({ page, fixtureUrl }) => {
    await page.goto(fixtureUrl);
    const pano = page.getByTestId('google-panorama');
    const next = page.getByRole('button', { name: 'Next round' });
    const togglePanorama = page.getByRole('button', { name: 'Toggle panorama' });
    const toggleMovement = page.getByRole('button', { name: 'Toggle movement' });

    await expect(pano).toHaveAttribute('data-pano', '1');
    await expect(pano).toHaveAttribute('data-instance', '1');
    await expect(pano).toHaveAttribute('data-resizes', '0');
    await next.click();
    await expect(pano).toHaveAttribute('data-pano', '2');
    await expect(pano).toHaveAttribute('data-instance', '1');
    await expect(pano).toHaveAttribute('data-resizes', '0');
    await togglePanorama.click();
    await expect(pano).toHaveCount(0);
    await next.click();
    await togglePanorama.click();
    await expect(pano).toHaveAttribute('data-pano', '3');
    await expect(pano).toHaveAttribute('data-option-updates', '0');
    await expect(pano).toHaveAttribute('data-instance', '1');
    await expect(pano).toHaveAttribute('data-resizes', '1');

    expect(JSON.parse((await pano.getAttribute('data-constructor-options')) ?? '{}')).toMatchObject(
      {
        panControl: false,
        zoomControl: false,
        motionTrackingControl: false,
        linksControl: true,
        clickToGo: true,
      },
    );
    await toggleMovement.click();
    await expect(pano).toHaveAttribute('data-option-updates', '1');
    await expect(pano).toHaveAttribute(
      'data-latest-options',
      '{"linksControl":false,"clickToGo":false}',
    );
    await next.click();
    await expect(pano).toHaveAttribute('data-pano', '4');
    await expect(pano).toHaveAttribute('data-option-updates', '1');
    await toggleMovement.click();
    await expect(pano).toHaveAttribute('data-option-updates', '2');
    await expect(pano).toHaveAttribute(
      'data-latest-options',
      '{"linksControl":true,"clickToGo":true}',
    );
  },
);

// Value: protects=initial no-move controls and changed movement on the same viewer across matches;
// fails_when=construction defaults to movement or remount misses lobby changes;
// why_new=in-round toggles exercise a mounted viewer; seam=none; no_claim=SDK interaction physics.
testPanorama(
  'Google panorama starts with movement off and applies the next match settings',
  async ({ page, fixtureUrl }) => {
    await page.goto(`${fixtureUrl}?movement=off`);
    const pano = page.getByTestId('google-panorama');

    await expect(pano).toHaveAttribute('data-pano', '1');
    expect(JSON.parse((await pano.getAttribute('data-constructor-options')) ?? '{}')).toMatchObject(
      {
        panControl: false,
        zoomControl: false,
        motionTrackingControl: false,
        linksControl: false,
        clickToGo: false,
      },
    );
    await expect(pano).toHaveAttribute('data-option-updates', '0');

    await page.getByRole('button', { name: 'Toggle panorama' }).click();
    await expect(pano).toHaveCount(0);
    await page.getByRole('button', { name: 'Toggle movement' }).click();
    await page.getByRole('button', { name: 'Start new match' }).click();

    await expect(pano).toHaveAttribute('data-pano', '2-1');
    await expect(pano).toHaveAttribute('data-instance', '1');
    await expect(pano).toHaveAttribute('data-resizes', '1');
    await expect(pano).toHaveAttribute('data-option-updates', '1');
    await expect(pano).toHaveAttribute(
      'data-latest-options',
      '{"linksControl":true,"clickToGo":true}',
    );
  },
);

// Value: protects=the real browser wrapper holds the fixed view even when the SDK tries to change it;
// fails_when=input reaches the camera, resize changes framing, or reporting links are blocked; seam=SDK fixture.
testPanorama(
  'NMPZ fits a locked 90° panorama to the viewport and keeps its camera fixed',
  async ({ page, fixtureUrl }) => {
    await page.setViewportSize({ width: 1440, height: 720 });
    await page.goto(`${fixtureUrl}?fixed`);
    const host = page.getByTestId('nmpz-panorama');
    const pano = page.getByTestId('google-panorama');
    await expect(page.getByTestId('frame-ready')).toHaveText('HD');
    const options: unknown = JSON.parse(
      (await pano.getAttribute('data-constructor-options')) ?? '{}',
    );
    expect(options).toMatchObject({
      pano: '1',
      pov: { heading: 137, pitch: 0 },
      zoom: 1,
      disableDefaultUI: true,
      clickToGo: false,
      linksControl: false,
      scrollwheel: false,
      disableDoubleClickZoom: true,
      motionTracking: false,
    });
    await expect(host).toHaveCSS('width', '1152px');
    await expect(host).toHaveCSS('height', '648px');
    await pano.hover();
    await page.mouse.down();
    await page.mouse.move(850, 450);
    await page.mouse.up();
    await page.mouse.wheel(0, -100);
    await pano.focus();
    await page.keyboard.press('ArrowRight');
    await pano.dispatchEvent('touchstart');
    await pano.dblclick();
    await expect(pano).toHaveAttribute('data-camera-inputs', '0');
    await pano.dispatchEvent('mock-sdk-camera-change');
    await expect(pano).toHaveAttribute('data-pano', '1');
    await expect(pano).toHaveAttribute('data-pov', '{"heading":137,"pitch":0}');
    await expect(pano).toHaveAttribute('data-zoom', '1');
    await page.setViewportSize({ width: 640, height: 880 });
    await expect(host).toHaveCSS('width', '640px');
    await expect(host).toHaveCSS('height', '360px');
    await expect(pano).toHaveAttribute('data-pano', '1');
    await expect(pano).toHaveAttribute('data-pov', '{"heading":137,"pitch":0}');
    await pano.getByRole('link', { name: 'Report image' }).click();
    await expect(page).toHaveURL(/#report$/);
  },
);

// Value: protects=a failed HD load still lets the human play the original view without recording a successful pano load;
// fails_when=a failed SDK status leaves a blank view or reports HD-ready; seam=browser SDK failure.
testPanorama(
  'NMPZ falls back to the shared image if Street View cannot load',
  async ({ page, fixtureUrl }) => {
    await page.route('**/fallback.png', (route) =>
      route.fulfill({
        contentType: 'image/svg+xml',
        body: '<svg xmlns="http://www.w3.org/2000/svg" width="640" height="360"/>',
      }),
    );
    await page.goto(`${fixtureUrl}?fixed&unavailable`);
    await expect(page.getByTestId('nmpz-panorama')).toHaveCount(0);
    await expect(page.getByRole('img', { name: 'Общий кадр панорамы NMPZ' })).toHaveAttribute(
      'src',
      '/fallback.png',
    );
    await expect(page.getByTestId('frame-ready')).toHaveText('JPEG');
    await expect(
      page.getByText('Детальная панорама не загрузилась.', { exact: false }),
    ).toBeVisible();
  },
);

// Value: protects=the HD viewer on a scaled display does not exceed the shared physical-pixel cap;
// fails_when=the limit is treated as CSS pixels; seam=browser wrapper on a DPR 2 context.
testPanorama(
  'NMPZ converts the shared HD bounds into CSS pixels on high-DPI screens',
  async ({ browser, fixtureUrl }) => {
    const page = await ruPage(browser, {
      viewport: { width: 1280, height: 720 },
      deviceScaleFactor: 2,
    });
    try {
      await page.goto(`${fixtureUrl}?fixed`);
      const host = page.getByTestId('nmpz-panorama');
      await expect(page.getByTestId('frame-ready')).toHaveText('HD');
      await expect(host).toHaveCSS('width', '576px');
      await expect(host).toHaveCSS('height', '324px');
    } finally {
      await page.close();
    }
  },
);

async function mountOpening(page: Page, fixtureUrl: string, options = '') {
  await page.clock.install({ time: 0 });
  await page.clock.pauseAt(60_000);
  await page.goto(`${fixtureUrl}?opening${options}`);
  const pano = page.getByTestId('google-panorama');
  await expect(pano).toHaveAttribute('data-pano', 'requested');
  await pano.dispatchEvent('mock-status');
  return pano;
}

async function receipts(page: Page): Promise<unknown> {
  return page.evaluate((): unknown => JSON.parse(document.body.dataset.receipts ?? '[]'));
}

// Compare the view_rendered fields with the SDK camera at the instant RoundCamera reports it.
testPanorama(
  'interactive opening reports the restored camera once after uncover',
  async ({ page, fixtureUrl }) => {
    const pano = await mountOpening(page, fixtureUrl);
    await page.clock.runFor(300);
    await pano.dispatchEvent('mock-zoom');
    await expect(pano).toHaveAttribute('data-pov', '{"heading":60,"pitch":14}');
    await expect(pano).toHaveAttribute('data-zoom', '3');
    expect(await receipts(page)).toEqual([]);

    await page.getByRole('button', { name: 'Uncover' }).dispatchEvent('click');
    await expect(pano).toHaveAttribute('data-pov', '{"heading":0,"pitch":0}');
    await expect(pano).toHaveAttribute('data-zoom', '0');
    expect(await receipts(page)).toEqual([]);
    await page.clock.runFor(100);
    const expected = [
      {
        opening: {
          viewerId: 'host',
          fields: {
            matchId: 'interactive',
            gen: 7,
            roundNumber: 2,
            heading: 0,
            pitch: 0,
            horizontalFov: 180,
          },
        },
        pano: 'requested',
        pov: { heading: 0, pitch: 0 },
        zoom: 0,
        covered: false,
      },
    ];
    expect(await receipts(page)).toEqual(expected);
    await pano.dispatchEvent('mock-status');
    await page.clock.runFor(300);
    expect(await receipts(page)).toEqual(expected);
  },
);

testPanorama(
  'a provider failure before paint cancels the interactive opening',
  async ({ page, fixtureUrl }) => {
    const pano = await mountOpening(page, fixtureUrl);
    await page.getByRole('button', { name: 'Uncover' }).dispatchEvent('click');
    await page.evaluate(() => {
      history.replaceState(null, '', '?opening&unavailable');
    });
    await pano.dispatchEvent('mock-status');
    await expect(page.getByRole('alert')).toBeVisible();
    await page.clock.runFor(100);
    expect(await receipts(page)).toEqual([]);
  },
);

testPanorama(
  'a late OK for another panorama cannot complete a pending opening',
  async ({ page, fixtureUrl }) => {
    const pano = await mountOpening(page, fixtureUrl);
    await page.getByRole('button', { name: 'Uncover' }).dispatchEvent('click');
    await page.clock.runFor(16);
    await pano.dispatchEvent('mock-stale');
    await expect(pano).toHaveAttribute('data-pano', 'previous');
    await page.clock.runFor(100);
    expect(await receipts(page)).toEqual([]);
  },
);

testPanorama(
  'SDK status counts the load but a blank or uniform viewer waits for an actual canvas draw',
  async ({ page, fixtureUrl }) => {
    const pano = await mountOpening(page, fixtureUrl, '&blank');
    await expect(page.locator('body')).toHaveAttribute('data-counted', 'true');
    await page.getByRole('button', { name: 'Uncover' }).dispatchEvent('click');
    await page.clock.runFor(250);
    expect(await receipts(page)).toEqual([]);
    await pano.dispatchEvent('mock-empty');
    await page.clock.runFor(250);
    expect(await receipts(page)).toEqual([]);
    // No second status or resize event accompanies the draw.
    await pano.dispatchEvent('mock-paint');
    await page.clock.runFor(250);
    expect(await receipts(page)).toHaveLength(1);
  },
);

testPanorama(
  'a single non-preserved WebGL preload counts after its drawing buffer clears and the viewer opens',
  async ({ page, fixtureUrl }) => {
    // Leave the compositor and media callbacks on the real browser clock.
    await page.goto(`${fixtureUrl}?opening&webgl`);
    const pano = page.getByTestId('google-panorama');
    await expect(pano).toHaveAttribute('data-pano', 'requested');
    const samples = await pano.locator('canvas').evaluate(async (canvas: HTMLCanvasElement) => {
      const gl = canvas.getContext('webgl');
      const probe = document.createElement('canvas');
      probe.width = 1;
      probe.height = 2;
      const context = probe.getContext('2d');
      if (!gl || !context) throw new Error('Missing canvas context');
      context.imageSmoothingEnabled = false;
      const sample = () => {
        context.clearRect(0, 0, 1, 2);
        context.drawImage(canvas, 0, 0, 1, 2);
        return Array.from(context.getImageData(0, 0, 1, 2).data);
      };
      const frame = () =>
        new Promise<number>((resolve) => {
          requestAnimationFrame(resolve);
        });
      canvas.dispatchEvent(new Event('mock-status', { bubbles: true }));
      canvas.dispatchEvent(new Event('mock-paint', { bubbles: true }));
      const painted = sample();
      await frame();
      await frame();
      return {
        preserved: gl.getContextAttributes()?.preserveDrawingBuffer,
        painted,
        later: sample(),
      };
    });
    expect(samples).toEqual({
      preserved: false,
      painted: [0, 0, 255, 255, 0, 255, 0, 255],
      later: [0, 0, 0, 0, 0, 0, 0, 0],
    });
    expect(await receipts(page)).toEqual([]);
    await page.getByRole('button', { name: 'Uncover' }).dispatchEvent('click');
    await expect
      .poll(() => receipts(page))
      .toMatchObject([
        { pano: 'requested', pov: { heading: 0, pitch: 0 }, zoom: 0, covered: false },
      ]);
  },
);

testPanorama(
  'a WebGL draw before SDK status survives presentation without canvas capture support',
  async ({ page, fixtureUrl }) => {
    await page.addInitScript(() => {
      Reflect.deleteProperty(HTMLCanvasElement.prototype, 'captureStream');
    });
    await page.goto(`${fixtureUrl}?opening&webgl`);
    const pano = page.getByTestId('google-panorama');
    await expect(pano).toHaveAttribute('data-pano', 'requested');
    const alpha = await pano.locator('canvas').evaluate(async (canvas: HTMLCanvasElement) => {
      if (Reflect.has(canvas, 'captureStream')) throw new Error('Canvas capture still available');
      const gl = canvas.getContext('webgl');
      if (!gl) throw new Error('Missing WebGL context');
      canvas.dispatchEvent(new Event('mock-paint', { bubbles: true }));
      await new Promise<void>((resolve) => {
        requestAnimationFrame(() => {
          requestAnimationFrame(() => {
            resolve();
          });
        });
      });
      const pixel = new Uint8Array(4);
      gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
      return pixel[3];
    });
    expect(alpha).toBe(0);
    await pano.dispatchEvent('mock-status');
    expect(await receipts(page)).toEqual([]);
    await page.getByRole('button', { name: 'Uncover' }).dispatchEvent('click');
    await expect.poll(() => receipts(page)).toMatchObject([{ pano: 'requested', covered: false }]);
  },
);

testPanorama(
  'imagery first painted after the player moves cannot certify the opening camera',
  async ({ page, fixtureUrl }) => {
    const pano = await mountOpening(page, fixtureUrl, '&blank');
    await page.getByRole('button', { name: 'Uncover' }).dispatchEvent('click');
    await page.clock.runFor(250);
    await pano.dispatchEvent('mock-zoom');
    await pano.dispatchEvent('mock-paint');
    await page.clock.runFor(250);
    await expect(pano.locator('canvas')).toBeVisible();
    await expect(pano).toHaveAttribute('data-pov', '{"heading":0,"pitch":14}');
    await expect(pano).toHaveAttribute('data-zoom', '3');
    expect(await receipts(page)).toEqual([]);
  },
);

testPanorama(
  'locked SDK ignores hidden and control imagery, then accepts the loaded visible image',
  async ({ page, fixtureUrl }) => {
    const pano = await mountOpening(page, fixtureUrl, '&locked&blank');
    await expect(page.locator('body')).toHaveAttribute('data-counted', 'true');
    await page.getByRole('button', { name: 'Uncover' }).dispatchEvent('click');
    await page.clock.runFor(250);
    expect(await receipts(page)).toEqual([]);
    await pano.dispatchEvent('mock-image');
    const image = pano.locator('img');
    await image.evaluate(async (el: HTMLImageElement) => {
      el.setAttribute('role', 'button');
      await el.decode();
    });
    await page.clock.runFor(250);
    expect(await receipts(page)).toEqual([]);
    await image.evaluate((el) => {
      el.removeAttribute('role');
      el.style.opacity = '0';
    });
    await page.clock.runFor(250);
    expect(await receipts(page)).toEqual([]);
    await image.evaluate((el) => {
      el.style.opacity = '1';
    });
    await page.clock.runFor(250);
    expect(await receipts(page)).toMatchObject([
      { pano: 'requested', pov: { heading: 137 }, zoom: 1 },
    ]);
  },
);

testPanorama(
  'a modal covering the viewer between frames defers the opening until dismissal',
  async ({ page, fixtureUrl }) => {
    await mountOpening(page, fixtureUrl);
    await page.getByRole('button', { name: 'Uncover' }).dispatchEvent('click');
    await page.clock.runFor(16);
    await page.evaluate(() => {
      const dialog = document.createElement('dialog');
      document.body.append(dialog);
      dialog.showModal();
    });
    await page.clock.runFor(250);
    expect(await receipts(page)).toEqual([]);
    await page.evaluate(() => document.querySelector('dialog')?.close());
    await page.clock.runFor(250);
    expect(await receipts(page)).toHaveLength(1);
  },
);

testPanorama(
  'a reused SDK canvas must change after selecting a different panorama',
  async ({ page, fixtureUrl }) => {
    const pano = await mountOpening(page, fixtureUrl);
    await page.getByRole('button', { name: 'Uncover' }).dispatchEvent('click');
    await page.clock.runFor(100);
    expect(await receipts(page)).toHaveLength(1);
    await page.getByRole('button', { name: 'Next round' }).dispatchEvent('click');
    await expect(pano).toHaveAttribute('data-pano', 'next');
    await expect(pano).toHaveAttribute('data-instance', '1');
    await pano.dispatchEvent('mock-status');
    await page.clock.runFor(250);
    expect(await receipts(page)).toHaveLength(1);
    await pano.dispatchEvent('mock-paint');
    await page.clock.runFor(250);
    expect(await receipts(page)).toMatchObject([{ pano: 'requested' }, { pano: 'next' }]);
  },
);
