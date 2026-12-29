import { ConfigError, loadConfig, type AppConfig } from '../config/env.js';
import { connectDb, disconnectDb } from '../db/mongo.js';
import { resetDevices } from '../services/auth/provisioning.js';
import { loadDotEnvIfPresent } from '../utils/env.js';

function loadConfigOrExit(): AppConfig {
  try {
    return loadConfig(process.env);
  } catch (err) {
    console.error(err instanceof ConfigError ? err.message : String(err));
    process.exit(1);
  }
}

async function main(): Promise<void> {
  loadDotEnvIfPresent();
  const config = loadConfigOrExit();
  await connectDb(config.mongodbUri);
  try {
    const result = await resetDevices();
    console.log(
      `Revoked ${result.devices} device(s) and ${result.sessions} session(s); cleared ${result.challenges} pending login challenge(s).`,
    );
  } finally {
    await disconnectDb();
  }
}

main().catch((err: unknown) => {
  console.error(err instanceof Error ? err.message : String(err));
  process.exitCode = 1;
});
