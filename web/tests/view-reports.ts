import type { Page } from '@playwright/test';
import type { ClientMessage, ClientViewState, ServerMessage } from '../../shared/protocol';

/** Observe the renderer's own reports, including any premature ones, without intercepting traffic. */
export function watchViewReports(page: Page) {
  const reports: {
    phase?: ClientViewState['phase'];
    heading: number;
    pitch: number;
    horizontalFov: number;
  }[] = [];
  page.on('websocket', (socket) => {
    let phase: ClientViewState['phase'] | undefined;
    socket.on('framereceived', ({ payload }) => {
      const message = JSON.parse(payload.toString()) as ServerMessage;
      if (message.type === 'state') phase = message.view.phase;
    });
    socket.on('framesent', ({ payload }) => {
      const message = JSON.parse(payload.toString()) as ClientMessage;
      if (message.type !== 'view_rendered') return;
      const { heading, pitch, horizontalFov } = message;
      reports.push({ phase, heading, pitch, horizontalFov });
    });
  });
  return reports;
}
