# Contributing

Contributions that improve reliability, Socket.IO room management, or TypeScript ergonomics are welcome.

## Development setup

```bash
npm install
npm run typecheck
npm run build
npm run smoke
```

## Guidelines

- Keep TypeScript strict (`npm run typecheck` must pass with zero errors).
- Reuse the official Siebly exchange SDK clients and exported types rather than hardcoding exchange REST or WebSocket URLs.
- Keep public market-data flows working with zero API keys.
- Run `npm run smoke` against live mainnet before opening a pull request.
