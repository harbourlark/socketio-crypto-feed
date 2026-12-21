# Security Policy

## Public market data only

`socketio-crypto-feed` reads public market data and read-only public Hyperliquid wallet state. It does not require or store exchange API keys.

## Extending with authenticated Siebly SDK calls

If you add private exchange endpoints or order placement in your own fork:

- Store credentials in environment variables or a dedicated secrets manager, never in source control.
- Configure strict IP whitelists on every exchange API key.
- Grant each API key only the minimum permissions needed for the required capabilities (for example, read-only or trade-only without withdrawal access).
- Restrict Socket.IO `corsOrigin` to trusted origins in production instead of the default `*`.

## Reporting a vulnerability

Please open a private security advisory or an issue at https://github.com/harbourlark/socketio-crypto-feed/issues with reproduction steps.
