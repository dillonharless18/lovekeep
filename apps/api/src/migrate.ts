import { readMigrateConfig } from "./composition/config";
import { connectDatabase } from "./postgres/database";
import { runMigrateCommand } from "./postgres/migrate-command";

const db = connectDatabase(readMigrateConfig(process.env).databaseUrl);
try {
  const { ok, lines } = await runMigrateCommand(db, process.argv.slice(2));
  for (const line of lines) (ok ? console.log : console.error)(line);
  process.exitCode = ok ? 0 : 1;
} finally {
  await db.destroy();
}
