# Clerk setup

Use the existing application and the correct development environment. Supply the matching publishable key and server-side secret privately. Configure the allowed origin and issuer for the target. Never put a secret in a Vite-prefixed variable.

Run `npm run dev:clerk` for authenticated local development. Check compiled frontend configuration with `npm run check:deploy`. Local browser tests build a separate bundle and use synthetic identities. Production sign-in requires separate verification.
