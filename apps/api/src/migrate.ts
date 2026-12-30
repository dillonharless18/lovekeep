import { readMigrateConfig } from "./composition/config";
import { connectDatabase, DATABASE_TIME_LIMITS } from "./postgres/database";
import { describeWithoutMessage } from "./postgres/errors";
import { runMigrateCommand } from "./postgres/migrate-command";

const { databaseUrl } = readMigrateConfig(process.env);

const stopMigrating = (error: unknown) => {
  console.error(`Migrating stopped (${describeWithoutMessage(error)}). Run migrate status to see what is applied.`);
  process.exit(1);
};

process.on("uncaughtException", stopMigrating);

const db = connectDatabase(databaseUrl, DATABASE_TIME_LIMITS, stopMigrating);
try {
  const { ok, lines } = await runMigrateCommand(db, process.argv.slice(2));
  for (const line of lines) (ok ? console.log : console.error)(line);
  process.exitCode = ok ? 0 : 1;
} finally {
  await db.destroy();
}
