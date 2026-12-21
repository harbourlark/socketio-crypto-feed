#!/usr/bin/env node
import { readFileSync, realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createCryptoFeedServer } from './server.js';
import { ValidationError, validatePort, validateThrottleMs } from './validation.js';

export interface ParsedCliArgs {
  readonly port: number;
  readonly host: string;
  readonly throttleMs: number;
  readonly corsOrigin?: string | string[];
  readonly help: boolean;
  readonly version: boolean;
}

function getPackageVersion(): string {
  try {
    const pkgPath = new URL('../package.json', import.meta.url);
    const parsed = JSON.parse(readFileSync(pkgPath, 'utf8')) as { version?: string };
    return parsed.version ?? '0.0.0';
  } catch {
    return '0.0.0';
  }
}

export function getHelpText(): string {
  return [
    'Usage: socketio-crypto-feed [options]',
    '',
    'Typed Socket.IO v4 crypto market-data server across Hyperliquid and 10 exchanges (zero API keys).',
    '',
    'Options:',
    '  -p, --port <port>          HTTP/Socket.IO port (default: $PORT or 3100)',
    '  -H, --host <host>          Bind address (default: $HOST or 127.0.0.1)',
    '  -t, --throttle <ms>        Hyperliquid allMids emit throttle in ms (default: $THROTTLE_MS or 200)',
    '      --cors <origins>       Comma-separated CORS origins (default: *)',
    '  -v, --version              Print package version and exit',
    '  -h, --help                 Show this help message and exit',
  ].join('\n');
}

function parseNumberFlag(raw: string | undefined, flag: string): number {
  if (raw === undefined || raw.trim().length === 0) {
    throw new ValidationError(`Missing value for ${flag}`);
  }
  const parsed = Number(raw);
  if (!Number.isFinite(parsed)) {
    throw new ValidationError(`Invalid numeric value for ${flag}: "${raw}"`);
  }
  return parsed;
}

export function parseCliArgs(
  argv: ReadonlyArray<string>,
  env: NodeJS.ProcessEnv = process.env,
): ParsedCliArgs {
  let port = env['PORT'] ? parseNumberFlag(env['PORT'], 'PORT') : 3100;
  let host = env['HOST']?.trim() || '127.0.0.1';
  let throttleMs = env['THROTTLE_MS'] ? parseNumberFlag(env['THROTTLE_MS'], 'THROTTLE_MS') : 200;
  let corsOrigin: string | string[] | undefined;
  let help = false;
  let version = false;

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (!arg) continue;

    if (arg === '-h' || arg === '--help') {
      help = true;
      continue;
    }
    if (arg === '-v' || arg === '--version') {
      version = true;
      continue;
    }
    if (arg === '-p' || arg === '--port') {
      port = parseNumberFlag(argv[++i], arg);
      continue;
    }
    if (arg.startsWith('--port=')) {
      port = parseNumberFlag(arg.slice('--port='.length), '--port');
      continue;
    }
    if (arg === '-H' || arg === '--host') {
      const value = argv[++i];
      if (!value || value.trim().length === 0) {
        throw new ValidationError(`Missing value for ${arg}`);
      }
      host = value.trim();
      continue;
    }
    if (arg.startsWith('--host=')) {
      const value = arg.slice('--host='.length).trim();
      if (value.length === 0) {
        throw new ValidationError('Missing value for --host');
      }
      host = value;
      continue;
    }
    if (arg === '-t' || arg === '--throttle') {
      throttleMs = parseNumberFlag(argv[++i], arg);
      continue;
    }
    if (arg.startsWith('--throttle=')) {
      throttleMs = parseNumberFlag(arg.slice('--throttle='.length), '--throttle');
      continue;
    }
    if (arg === '--cors') {
      const value = argv[++i];
      if (!value || value.trim().length === 0) {
        throw new ValidationError('Missing value for --cors');
      }
      const list = value.split(',').map((s) => s.trim()).filter(Boolean);
      corsOrigin = list.length === 1 ? list[0] : list;
      continue;
    }
    if (arg.startsWith('--cors=')) {
      const value = arg.slice('--cors='.length).trim();
      if (value.length === 0) {
        throw new ValidationError('Missing value for --cors');
      }
      const list = value.split(',').map((s) => s.trim()).filter(Boolean);
      corsOrigin = list.length === 1 ? list[0] : list;
      continue;
    }

    throw new ValidationError(`Unknown option: ${arg}`);
  }

  return {
    port: validatePort(port, 3100),
    host,
    throttleMs: validateThrottleMs(throttleMs, 200),
    corsOrigin,
    help,
    version,
  };
}

function isMainModule(): boolean {
  const entry = process.argv[1];
  if (!entry) return false;
  try {
    return realpathSync(fileURLToPath(import.meta.url)) === realpathSync(entry);
  } catch {
    return false;
  }
}

export async function runCli(argv: ReadonlyArray<string> = process.argv.slice(2)): Promise<void> {
  let parsed: ParsedCliArgs;
  try {
    parsed = parseCliArgs(argv);
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    console.error(`Error: ${message}`);
    console.error('Run "socketio-crypto-feed --help" for usage.');
    process.exit(2);
  }

  if (parsed.help) {
    console.log(getHelpText());
    return;
  }
  if (parsed.version) {
    console.log(getPackageVersion());
    return;
  }

  const server = createCryptoFeedServer({
    port: parsed.port,
    host: parsed.host,
    throttleMs: parsed.throttleMs,
    corsOrigin: parsed.corsOrigin,
  });

  const info = await server.listen();
  console.log(`Socket.IO crypto feed listening at ${info.url}`);
  console.log(`Health check: ${info.url}/health`);

  let shuttingDown = false;
  const shutdown = async () => {
    if (shuttingDown) return;
    shuttingDown = true;
    await server.close();
    process.exit(0);
  };

  process.on('SIGINT', () => {
    void shutdown();
  });
  process.on('SIGTERM', () => {
    void shutdown();
  });
}

if (isMainModule()) {
  runCli().catch((err: unknown) => {
    console.error(err instanceof Error ? err.message : String(err));
    process.exit(1);
  });
}
