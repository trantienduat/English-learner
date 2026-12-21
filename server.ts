import 'dotenv/config';
import { createApp } from './server/app.ts';

function resolvePort(): number {
  const portFlagIdx = process.argv.indexOf('--port');
  if (portFlagIdx !== -1 && process.argv[portFlagIdx + 1]) {
    const cliPort = Number(process.argv[portFlagIdx + 1]);
    if (Number.isFinite(cliPort) && cliPort > 0) return cliPort;
  }
  const envPort = Number(process.env.PORT);
  if (Number.isFinite(envPort) && envPort > 0) return envPort;
  return 3000;
}

async function startServer() {
  const port = resolvePort();
  const host = (process.env.HOST || '0.0.0.0').trim() || '0.0.0.0';
  const app = await createApp({ enableVite: true });
  app.listen(port, host, () => {
    console.log(`LingoStep server listening on http://${host}:${port}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
