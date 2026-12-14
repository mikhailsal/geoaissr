import { expect, test, type Page } from '@playwright/test';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { createServer } from 'vite';

const fixture = `<script>
  import PanoView from '../components/PanoView.svelte';
  let round = $state(1);
  let show = $state(true);
  let move = $state(new URLSearchParams(window.location.search).get('movement') !== 'off');
  let match = $state(1);
  const panoId = $derived(match === 1 ? String(round) : [match, round].join('-'));
</script>
<button onclick={() => { round += 1; }}>Next round</button>
<button onclick={() => { show = !show; }}>Toggle panorama</button>
<button onclick={() => { move = !move; }}>Toggle movement</button>
{#if !show}
  <button onclick={() => { match += 1; round = 1; show = true; }}>Start new match</button>
{/if}
{#if show}
  <PanoView fakeMode={false} browserMapsKey="fixture" {panoId}
    fakeSceneIndex={0} roundNumber={round} moveEnabled={move}
    onPanoLoaded={() => {}} onClientError={() => {}} />
{/if}`;

async function observePanoramaOptions(page: Page): Promise<void> {
  await page.addInitScript(() => {
    let instances = 0;
    class PanoramaFixture {
      constructor(
        private host: HTMLDivElement,
        options: google.maps.StreetViewPanoramaOptions,
      ) {
        host.dataset.testid = 'google-panorama';
        host.dataset.constructorOptions = JSON.stringify(options);
        host.dataset.optionUpdates = '0';
        host.dataset.instance = String(++instances);
        host.dataset.resizes = '0';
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
      }

      getPano(): string {
        return this.host.dataset.pano ?? '';
      }

      getStatus(): string {
        return 'OK';
      }

      getPov(): google.maps.StreetViewPov {
        return { heading: 0, pitch: 0 };
      }

      setPov(): void {}
      setZoom(): void {}

      addListener(): { remove: () => void } {
        return { remove: () => undefined };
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
