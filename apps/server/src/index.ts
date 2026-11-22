import { buildApp } from './app.js';

async function main(): Promise<void> {
  const runtime = await buildApp({ autoStartLoops: true });

  await runtime.app.listen({
    host: runtime.config.host,
    port: runtime.config.port,
  });

  const devUrl = `http://127.0.0.1:${runtime.config.webDevPort}/#token=${runtime.config.sessionSecret}`;
  const prodUrl = `http://127.0.0.1:${runtime.config.port}/#token=${runtime.config.sessionSecret}`;

  console.log('\n==============================================================');
  console.log(' Stockbit Multi-Account Controller — Phase 4 Ready (DRY-RUN)');
  console.log('==============================================================');
  console.log(` Server API : http://${runtime.config.host}:${runtime.config.port}`);
  if (runtime.config.isProduction) {
    console.log(` Control UI : ${prodUrl}`);
  } else {
    console.log(` Control UI : ${devUrl}`);
  }
  console.log(` Data Dir   : ${runtime.config.dataDir}`);
  console.log('==============================================================\n');

  let shuttingDown = false;
  const handleSignal = async (signal: string) => {
    if (shuttingDown) return;
    shuttingDown = true;
    console.log(`\nReceived ${signal}, closing Chrome profiles and shutting down...`);
    await runtime.shutdown();
    process.exit(0);
  };

  process.on('SIGINT', () => void handleSignal('SIGINT'));
  process.on('SIGTERM', () => void handleSignal('SIGTERM'));
}

main().catch((err) => {
  console.error('Failed to start Stockbit Controller server:', err);
  process.exit(1);
});
