import { describe, expect, it, vi } from 'vitest';
import {
  proxyApiRequest as onRequest,
  proxySocketRequest as onSocketRequest,
} from '../../functions/lib/api-proxy';

/**
 * auctionarena.pages.dev is a Pages project bound to the Worker as the WORKER
 * service. Without this function, /api/* falls through to the SPA fallback and
 * returns index.html, so sign-in and room creation silently fail. These tests
 * pin the proxy contract so a future deploy cannot regress it again.
 */
function context(
  path: string,
  {
    method = 'GET',
    body = null as string | null,
    worker = null as { fetch: (r: Request) => Promise<Response> } | null,
  } = {},
) {
  const url = 'https://auctionarena.pages.dev' + path;
  const next = vi.fn(async () => new Response('static asset', { status: 200 }));
  return {
    next,
    ctx: {
      request: new Request(url, { method, body }),
      env: worker ? { WORKER: worker } : {},
      next,
    },
  };
}

describe('Pages API proxy', () => {
  it('forwards /api requests to the bound Worker', async () => {
    const seen: Request[] = [];
    const worker = {
      fetch: async (request: Request) => {
        seen.push(request);
        return new Response('{"ok":true}', { status: 200, headers: { 'Content-Type': 'application/json' } });
      },
    };
    const { ctx, next } = context('/api/health', { worker });
    const response = await onRequest(ctx);
    expect(response.status).toBe(200);
    expect(await response.text()).toBe('{"ok":true}');
    expect(seen).toHaveLength(1);
    expect(seen[0].url).toBe('https://auctionarena.pages.dev/api/health');
    expect(next).not.toHaveBeenCalled();
  });

  it('preserves method, query string, body and headers', async () => {
    let captured: Request | undefined;
    const worker = {
      fetch: async (request: Request) => {
        captured = request;
        return new Response('{}', { status: 200 });
      },
    };
    const { ctx } = context('/api/rooms?afterVersion=7', {
      method: 'POST',
      body: JSON.stringify({ name: 'Room' }),
      worker,
    });
    ctx.request.headers.set('Authorization', 'Bearer test-token');
    ctx.request.headers.set('Content-Type', 'application/json');
    await onRequest(ctx);
    expect(captured).toBeDefined();
    expect(captured!.method).toBe('POST');
    expect(captured!.url).toContain('afterVersion=7');
    expect(await captured!.text()).toBe('{"name":"Room"}');
    expect(captured!.headers.get('Authorization')).toBe('Bearer test-token');
  });

  it('passes through Worker errors untouched, including 401', async () => {
    const worker = { fetch: async () => new Response('{"code":"UNAUTHORIZED"}', { status: 401 }) };
    const { ctx } = context('/api/rooms', { worker });
    const response = await onRequest(ctx);
    expect(response.status).toBe(401);
  });

  it('serves static pages and the SPA fallback without proxying', async () => {
    const worker = {
      fetch: async () => {
        throw new Error('must not be called');
      },
    };
    for (const path of ['/', '/index.html', '/assets/index-abc.js', '/room/ABCDEF']) {
      const { ctx, next } = context(path, { worker });
      const response = await onRequest(ctx);
      expect(await response.text()).toBe('static asset');
      expect(next).toHaveBeenCalledTimes(1);
    }
  });

  it('returns a JSON 503 when the Worker binding is missing', async () => {
    const { ctx } = context('/api/health');
    const response = await onRequest(ctx);
    expect(response.status).toBe(503);
    expect(response.headers.get('Content-Type')).toBe('application/json');
    expect(JSON.parse(await response.text()).code).toBe('API_UNAVAILABLE');
  });
});

function socketContext(
  path: string,
  worker: { fetch: (r: Request) => Promise<Response> } | null,
  headers: Record<string, string> = {},
) {
  const url = 'https://auctionarena.pages.dev' + path;
  const next = vi.fn(async () => new Response('static asset', { status: 200 }));
  return {
    next,
    ctx: {
      request: new Request(url, { headers }),
      env: worker ? { WORKER: worker } : {},
      next,
    },
  };
}

function upgradeResponse(protocol: string): Response {
  // Node cannot construct a 101 Response; the Worker does, and the proxy must
  // pass it through untouched. Mirror the room-DO test's cast stub.
  return {
    status: 101,
    headers: new Headers({ 'Sec-WebSocket-Protocol': protocol, Upgrade: 'websocket' }),
  } as unknown as Response;
}

describe('Pages WebSocket proxy', () => {
  it('forwards /ws upgrades to the bound Worker with upgrade headers and ticket subprotocol', async () => {
    const seen: Request[] = [];
    const worker = {
      fetch: async (request: Request) => {
        seen.push(request);
        return upgradeResponse('ticket.abc');
      },
    };
    const { ctx, next } = socketContext('/ws?room=ABCDEF', worker, {
      Connection: 'Upgrade',
      Upgrade: 'websocket',
      'Sec-WebSocket-Key': 'test-key',
      'Sec-WebSocket-Version': '13',
      'Sec-WebSocket-Protocol': 'ticket.abc',
    });
    const response = await onSocketRequest(ctx);
    expect(response.status).toBe(101);
    expect(seen).toHaveLength(1);
    expect(seen[0].url).toBe('https://auctionarena.pages.dev/ws?room=ABCDEF');
    expect(seen[0].headers.get('Upgrade')).toBe('websocket');
    expect(seen[0].headers.get('Connection')).toBe('Upgrade');
    expect(seen[0].headers.get('Sec-WebSocket-Protocol')).toBe('ticket.abc');
    expect(seen[0].headers.get('Sec-WebSocket-Key')).toBe('test-key');
    expect(next).not.toHaveBeenCalled();
  });

  it('lets the upgrade response through untouched so the subprotocol is negotiated', async () => {
    const worker = { fetch: async () => upgradeResponse('ticket.abc') };
    const { ctx } = socketContext('/ws?room=ABCDEF', worker, {
      Connection: 'Upgrade',
      Upgrade: 'websocket',
      'Sec-WebSocket-Protocol': 'ticket.abc',
    });
    const response = await onSocketRequest(ctx);
    expect(response.status).toBe(101);
    expect(response.headers.get('Sec-WebSocket-Protocol')).toBe('ticket.abc');
  });

  it('returns a JSON 503 when the Worker binding is missing for /ws', async () => {
    const { ctx, next } = socketContext('/ws?room=ABCDEF', null, {
      Connection: 'Upgrade',
      Upgrade: 'websocket',
      'Sec-WebSocket-Protocol': 'ticket.abc',
    });
    const response = await onSocketRequest(ctx);
    expect(response.status).toBe(503);
    expect(JSON.parse(await response.text()).code).toBe('API_UNAVAILABLE');
    expect(next).not.toHaveBeenCalled();
  });
});
