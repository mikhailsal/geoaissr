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
    if (new URLSearchParams(window.location.search).has('fixed')) {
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
    return new URLSearchParams(window.location.search).has('unavailable') ? 'ZERO_RESULTS' : 'OK';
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

export function installStreetViewFixture(): void {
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
}
