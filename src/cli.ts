import { createCryptoFeedServer } from './server.js';

const port = Number(process.env['PORT'] ?? 3100);
const host = process.env['HOST'] ?? '127.0.0.1';
const throttleMs = Number(process.env['THROTTLE_MS'] ?? 200);

const server = createCryptoFeedServer({ port, host, throttleMs });

const info = await server.listen();
console.log(`Socket.IO crypto feed listening at ${info.url}`);
console.log(`Health check: ${info.url}/health`);

const shutdown = async () => {
  await server.close();
  process.exit(0);
};

process.on('SIGINT', () => {
  void shutdown();
});
process.on('SIGTERM', () => {
  void shutdown();
});
