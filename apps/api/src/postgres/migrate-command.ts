import type { Kysely } from "kysely";
import type { MigrationResultSet } from "kysely/migration";
import { makeMigrator, type Database } from "./database";
import { describeWithoutMessage } from "./errors";
import { readSchema } from "./schema";
import { migrateCommandFrom, refusalOf, type MigrateCommand, type MigrationRefusal, type Schema } from "./schema-core";

export type MigrateOutcome = { readonly ok: boolean; readonly lines: readonly string[] };

const USAGE = [
  "Usage: migrate <command>",
  "  up           apply every pending migration",
  "  down         take the last applied migration down",
  "  down <name>  take down every migration applied after <name>, keeping <name>",
  "  status       list the applied and pending migrations",
];

const refusalLine = (refusal: MigrationRefusal) =>
  refusal.reason === "database-is-newer"
    ? `Nothing was changed: the database holds migrations this code doesn't know (${refusal.unknown.join(", ")}). Run migrate from the newer code.`
    : `Nothing was changed: ${refusal.target} isn't an applied migration.`;

const statusLines = ({ applied, pending, unknown }: Schema) => [
  ...applied.map((name) => `applied  ${name}`),
  ...pending.map((name) => `pending  ${name}`),
  ...unknown.map((name) => `unknown  ${name}`),
];

const failureLine = ({ error, results = [] }: MigrationResultSet) => {
  const failed = results.find(({ status }) => status === "Error");
  const reason = describeWithoutMessage(error);
  return failed
    ? `Migration ${failed.migrationName} failed (${reason}). Everything this run did was rolled back.`
    : `Migrating failed (${reason}).`;
};

const outcomeOf = (ran: MigrationResultSet, did: string, nothingToDo: string): MigrateOutcome => {
  if (ran.error) return { ok: false, lines: [failureLine(ran)] };
  const names = (ran.results ?? []).filter(({ status }) => status === "Success").map(({ migrationName }) => migrationName);
  return { ok: true, lines: names.length === 0 ? [nothingToDo] : names.map((name) => `${did} ${name}`) };
};

const run = async (db: Kysely<Database>, command: MigrateCommand, schema: Schema): Promise<MigrateOutcome> => {
  const migrator = makeMigrator(db);
  switch (command.kind) {
    case "status":
      return { ok: true, lines: statusLines(schema) };
    case "up":
      return outcomeOf(await migrator.migrateToLatest(), "Applied", "Nothing to apply.");
    case "down":
      return outcomeOf(
        await (command.backTo === undefined ? migrator.migrateDown() : migrator.migrateTo(command.backTo)),
        "Took down",
        "Nothing to take down.",
      );
  }
};

export const runMigrateCommand = async (db: Kysely<Database>, args: readonly string[]): Promise<MigrateOutcome> => {
  const command = migrateCommandFrom(args);
  if (!command) return { ok: false, lines: USAGE };
  const schema = await readSchema(db);
  const refusal = refusalOf(command, schema);
  return refusal ? { ok: false, lines: [refusalLine(refusal)] } : run(db, command, schema);
};
