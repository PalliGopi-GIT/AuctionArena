# Deployment

The public entrypoint is Cloudflare Pages. The staging Worker hosts the Hono API and binds the Room and Directory Durable Objects. The Wrangler configuration defines environment-specific bindings and migration tags. Preserve applied migration tags.

Build with the intended Clerk publishable key. Run `npm run build`, `npm run check:deploy` and `npm run check:staging -- --config-only` before proposing a release. Production-key builds use `npm run build:production`. E2E builds use their own output directory and local identities.

Verify the allowed Pages origin, Clerk issuer, API routing and socket upgrade for the intended environment. Obtain owner approval before a remote change. Record the previous Pages build and Worker version so operators can restore compatible artifacts together.
