import { createDocumentStore } from './lib/store.js';
import { createMindmapRouteHandler, ROUTE_PREFIX } from './lib/routes.js';

export const name = 'mindmap-studio';
export const inject = ['webServer', 'connection'];

const VERSION = '0.1.0';

/**
 * Host half of 墨图. It owns document extraction, generation (local rules or the
 * default DSH model), the document history, and the browser-facing routes. The
 * Client half registers the sidebar page.
 */
export function apply(ctx) {
  const store = createDocumentStore();

  ctx.inject(['webServer', 'connection'], (hostCtx) => {
    const handler = createMindmapRouteHandler({
      ctx: hostCtx,
      connection: hostCtx.connection,
      store,
      version: VERSION,
    });
    hostCtx.effect(
      () =>
        hostCtx.webServer.register({
          kind: 'prefix',
          path: ROUTE_PREFIX,
          handler,
        }),
      'mindmap-studio: browser routes'
    );
  });
}
