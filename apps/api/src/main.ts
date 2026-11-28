import { createApp } from './app';
import { config } from './config';
import { ensureBucket } from './core/files';
import { metrics } from './core/metrics';

async function main() {
  await ensureBucket();
  const app = await createApp();
  app.enableShutdownHooks();
  await app.listen(config.port);
  metrics.log({ level: 'info', msg: `api listening on :${config.port}` });
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
