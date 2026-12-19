import { expect, test, type Page } from '@playwright/test';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { createServer } from 'vite';

const fixture = `<script>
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
</script>
<button style="position:relative;z-index:2" onclick={() => { round += 1; }}>Next round</button>
<button onclick={() => { show = !show; }}>Toggle panorama</button>
<button onclick={() => { move = !move; }}>Toggle movement</button>
{#if !show}
  <button onclick={() => { match += 1; round = 1; show = true; }}>Start new match</button>
{/if}
{#if show && fixed}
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

async function observePanoramaOptions(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const params = new URLSearchParams(window.location.search);
    let instances = 0;
    class PanoramaFixture {
      private pov = { heading: 0, pitch: 0 };
      private zoom = 0;
      private events = new EventTarget();
      constructor(
        private host: HTMLDivElement,
        options: google.maps.StreetViewPanoramaOptions,
      ) {
        host.dataset.testid = 'google-panorama';
        host.dataset.constructorOptions = JSON.stringify(options);
        host.dataset.optionUpdates = '0';
        host.dataset.instance = String(++instances);
        host.dataset.resizes = '0';
        if (options.pano) this.setPano(options.pano);
        if (options.pov) this.setPov(options.pov);
        if (options.zoom != null) this.setZoom(options.zoom);
        if (params.has('fixed')) {
          host.tabIndex = 0;
          host.dataset.cameraInputs = '0';
          for (const type of [
            'pointerdown',
            'pointermove',
            'wheel',
            'keydown',
            'touchstart',
            'dblclick',
          ]) {
            host.addEventListener(type, () => {
              host.dataset.cameraInputs = String(Number(host.dataset.cameraInputs) + 1);
              this.setPov({ heading: 0, pitch: 10 });
              this.setZoom(2);
            });
          }
          host.addEventListener('mock-sdk-camera-change', () => {
            this.setPano('unexpected');
            this.setPov({ heading: 26, pitch: 14 });
            this.setZoom(3);
          });
          const report = document.createElement('a');
          report.textContent = 'Report image';
          report.href = '#report';
          host.append(report);
        }
      }

      setOptions(options: google.maps.StreetViewPanoramaOptions): void {
        this.host.dataset.optionUpdates = String(Number(this.host.dataset.optionUpdates) + 1);
        this.host.dataset.latestOptions = JSON.stringify(options);
      }

      resize(): void {
        this.host.dataset.resizes = String(Number(this.host.dataset.resizes) + 1);
      }

      setPano(id: string): void {
        this.host.dataset.pano = id;
        this.events.dispatchEvent(new Event('pano_changed'));
      }

      getPano(): string {
        return this.host.dataset.pano ?? '';
      }

      getStatus(): string {
        return params.has('unavailable') ? 'ZERO_RESULTS' : 'OK';
      }

      getPov(): google.maps.StreetViewPov {
        return this.pov;
      }

      setPov(pov: google.maps.StreetViewPov): void {
        this.pov = pov;
        this.host.dataset.pov = JSON.stringify(pov);
        this.events.dispatchEvent(new Event('pov_changed'));
      }

      setZoom(zoom: number): void {
        this.zoom = zoom;
        this.host.dataset.zoom = String(zoom);
        this.events.dispatchEvent(new Event('zoom_changed'));
      }

      getZoom(): number {
        return this.zoom;
      }

      setVisible(): void {}

      addListener(name: string, cb: () => void): { remove: () => void } {
        this.events.addEventListener(name, cb);
        return {
          remove: () => {
            this.events.removeEventListener(name, cb);
          },
        };
      }
    }

    Object.defineProperty(window, 'google', {
      value: {
        maps: {
          version: 'fixture',
          importLibrary: () =>
            Promise.resolve({
              StreetViewPanorama: PanoramaFixture,
              event: {
                trigger: (pano: PanoramaFixture, event: string) => {
                  if (event === 'resize') pano.resize();
                },
              },
            }),
        },
      },
    });
  });
}

const testPanorama = test.extend<{ fixtureUrl: string }>({
  fixtureUrl: async ({ page }, use) => {
    const temp = mkdtempSync(path.resolve('web/src/pano-options-fixture-'));
    writeFileSync(path.join(temp, 'Fixture.svelte'), fixture);
    writeFileSync(
      path.join(temp, 'entry.js'),
      "import { mount } from 'svelte'; import Component from './Fixture.svelte'; mount(Component, { target: document.body });",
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
      await observePanoramaOptions(page);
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
    const page = await browser.newPage({
      viewport: { width: 1280, height: 720 },
      deviceScaleFactor: 2,
    });
    try {
      await observePanoramaOptions(page);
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
