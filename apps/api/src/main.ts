import { createApp } from './app';
import { assertProductionConfig, config } from './config';
import { ensureStorage } from './core/files';
import { metrics } from './core/metrics';

async function main() {
  assertProductionConfig();
  await ensureStorage();
  const app = await createApp();
  app.enableShutdownHooks();
  await app.listen(config.port);
  metrics.log({ level: 'info', msg: `api listening on :${config.port}` });
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
