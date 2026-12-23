import { proxySocketRequest } from './lib/api-proxy';

// Pages route for the room WebSocket. The implementation lives in
// functions/lib/api-proxy.ts so it can be unit tested without the Pages runtime.
export const onRequest = proxySocketRequest;
