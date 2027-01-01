import { expect, type Page } from '@playwright/test';
import { test, ruPage } from './russian-ui';
import type { ServerMessage } from '../../shared/protocol';
import { startIsolatedFakeServer } from './helpers';
import { reachResults } from './results-fixture';

async function observeGoogleCamera(page: Page): Promise<void> {
  await page.addInitScript(() => {
    class MapFixture {
      constructor(private host: HTMLDivElement) {
        host.dataset.testid = 'google-results-camera';
        host.dataset.fits = '0';
        host.addEventListener('pointerup', () => {
          host.dataset.center = 'panned';
        });
        host.addEventListener('wheel', () => {
          host.dataset.zoom = 'zoomed';
        });
      }
      fitBounds(): void {
        this.host.dataset.fits = String(Number(this.host.dataset.fits) + 1);
        this.host.dataset.center = 'fitted';
        this.host.dataset.zoom = 'fitted';
      }
    }
    class OverlayFixture {
      setMap(): void {}
    }
    class BoundsFixture {
      extend(): void {}
    }
    const google = {
      maps: {
        version: 'fixture',
        importLibrary: () =>
          Promise.resolve({
            Map: MapFixture,
            OverlayView: OverlayFixture,
            Polyline: OverlayFixture,
            LatLngBounds: BoundsFixture,
            event: { trigger: () => undefined },
          }),
      },
    };
    Object.defineProperty(window, 'google', { value: google });
  });
  await page.routeWebSocket(
    (url) => url.pathname === '/ws',
    (socket) => {
      const upstream = socket.connectToServer();
      upstream.onMessage((message) => {
        if (typeof message !== 'string') {
          socket.send(message);
          return;
        }
        const frame = JSON.parse(message) as ServerMessage;
        if (frame.type === 'hello_ok') frame.browserMapsKey = 'fixture';
        if (frame.type === 'state' && frame.view.phase === 'ROUND_RESULTS')
          frame.view.fakeMode = false;
        socket.send(JSON.stringify(frame));
      });
    },
  );
}

// Regression: ISSUE-003 — an overlay redraw refits the camera during round results.
// Found by /qa on 2026-12-02.
// Value: protects=results overlays leave pan and zoom alone; fails_when=late reveals or ready updates call fitBounds again; why_new=offline tests never run the Google controller; seam=none; no_claim=SDK camera method double, real WebSocket server.
test('Google results map only fits the round once and keeps its camera on readiness', async ({
  browser,
}) => {
  const app = await startIsolatedFakeServer({ rounds: 2 });
  const host = await ruPage(browser, { reducedMotion: 'no-preference' });
  const guest = await ruPage(browser, { reducedMotion: 'no-preference' });
  try {
    await observeGoogleCamera(host);
    await observeGoogleCamera(guest);
    await reachResults(app, host, guest);
    for (const page of [host, guest]) {
      const camera = page.getByTestId('google-results-camera');
      await expect(camera).toBeVisible();
      await page.keyboard.press('Space');
      await camera.dispatchEvent('pointerup');
      await camera.dispatchEvent('wheel');
    }
    await guest.getByRole('button', { name: 'Готов', exact: true }).click();
    await expect(host.getByText('Готовы: 1 из 1', { exact: true })).toBeVisible();
    await expect(guest.getByRole('button', { name: 'Вы готовы', exact: true })).toBeDisabled();
    for (const page of [host, guest]) {
      const camera = page.getByTestId('google-results-camera');
      await expect(camera).toHaveAttribute('data-center', 'panned');
      await expect(camera).toHaveAttribute('data-zoom', 'zoomed');
      await expect(camera).toHaveAttribute('data-fits', '1');
    }
  } finally {
    await Promise.all([host.close(), guest.close()]);
    await app.stop();
  }
});
