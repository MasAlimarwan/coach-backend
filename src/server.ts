import { createApp } from './app';
import { config } from './config';
import { ensureBucket } from './services/storage';
import { cleanupAuthSessions, purgeExpiredAudio } from './services/purge';
import { bootstrap } from './bootstrap';
import { recoverStuckSessions } from './services/pipeline';

async function main() {
  await ensureBucket();
  await bootstrap({ demo: config.SEED_DEMO === 'true' });
  const stuck = await recoverStuckSessions();
  if (stuck) console.log(`${stuck} sesi yang terputus ditandai gagal (bisa diulang)`);
  const app = createApp();
  app.listen(config.PORT, () => {
    console.log(`API berjalan di http://localhost:${config.PORT} (AI_MODE=${config.AI_MODE})`);
  });

  const runPurge = () => {
    purgeExpiredAudio().then((n) => n && console.log(`${n} audio kedaluwarsa dihapus`)).catch(console.error);
    cleanupAuthSessions().catch(console.error);
  };
  runPurge();
  setInterval(runPurge, 60 * 60 * 1000);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
