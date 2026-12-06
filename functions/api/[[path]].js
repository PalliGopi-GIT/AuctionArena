import { proxyApiRequest } from '../lib/api-proxy';

// Pages route for every depth of /api. The implementation lives in
// functions/lib/api-proxy.ts so it can be unit tested without the bracket name.
export const onRequest = proxyApiRequest;
