import { ConfigError, loadConfig, type AppConfig } from '../config/env.js';
import { connectDb, disconnectDb } from '../db/mongo.js';
import { provisionStarterUser } from '../services/auth/provisioning.js';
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
    const result = await provisionStarterUser(config);
    if (result.created) {
      console.log(`Starter account provisioned: ${config.starterEmail}`);
      console.log('You can now remove STARTER_PASSWORD from server/.env.');
    } else {
      console.log(`Starter account already exists (${config.starterEmail}); no changes made.`);
    }
  } finally {
    await disconnectDb();
  }
}

main().catch((err: unknown) => {
  console.error(err instanceof Error ? err.message : String(err));
  process.exitCode = 1;
});
