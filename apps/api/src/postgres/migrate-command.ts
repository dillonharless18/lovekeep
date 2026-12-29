import type { Kysely } from "kysely";
import type { MigrationResult, MigrationResultSet } from "kysely/migration";
import { makeMigrator, type Database } from "./database";
import { describeWithoutMessage, isLockTimeout } from "./errors";
import { AnotherMigrateRunning, TABLE_WAIT_SECONDS, underMigrationLock } from "./migration-lock";
import { readSchema, SchemaUnreadable } from "./schema";
import {
  changesTheSchema,
  decideMigration,
  migrateCommandFrom,
  type MigrateCommand,
  type MigrateDecision,
  type Schema,
} from "./schema-core";

export type MigrateOutcome = { readonly ok: boolean; readonly lines: readonly string[] };

const did = (...lines: readonly string[]): MigrateOutcome => ({ ok: true, lines });
const didNot = (...lines: readonly string[]): MigrateOutcome => ({ ok: false, lines });

const USAGE = [
  "Usage: migrate <command>",
  "  up                 apply every pending migration",
  "  down <name>        show what was applied after <name> and would come down",
  "  down <name> --yes  take it down, keeping <name>",
  "  down               show the same for the last applied migration",
  "  status             list the applied and pending migrations",
];

const NOTHING_TO_TAKE_DOWN = "Nothing to take down.";

const statusLines = ({ applied, pending, unknown }: Schema) => [
  ...applied.map((name) => `applied  ${name}`),
  ...pending.map((name) => `pending  ${name}`),
  ...unknown.map((name) => `unknown  ${name}`),
];

const failureLine = ({ error, results = [] }: MigrationResultSet) => {
  const failed = results.find(({ status }) => status === "Error");
  if (!failed) return `Migrating failed (${describeWithoutMessage(error)}).`;
  return isLockTimeout(error)
    ? `Migration ${failed.migrationName} waited ${TABLE_WAIT_SECONDS} seconds for a table in use. Everything this run did was rolled back. Run it again.`
    : `Migration ${failed.migrationName} failed (${describeWithoutMessage(error)}). Everything this run did was rolled back.`;
};

const resultLine = ({ direction, migrationName }: MigrationResult) =>
  `${direction === "Up" ? "Applied" : "Took down"} ${migrationName}`;

const outcomeOf = (ran: MigrationResultSet, nothingToDo: string): MigrateOutcome => {
  if (ran.error) return didNot(failureLine(ran));
  const lines = (ran.results ?? []).filter(({ status }) => status === "Success").map(resultLine);
  return lines.length === 0 ? did(nothingToDo) : did(...lines);
};

const carryOut = async (db: Kysely<Database>, decision: MigrateDecision, schema: Schema): Promise<MigrateOutcome> => {
  switch (decision.kind) {
    case "show-status":
      return did(...statusLines(schema));
    case "apply-pending":
      return outcomeOf(await makeMigrator(db).migrateToLatest(), "Nothing to apply.");
    case "take-down":
      return outcomeOf(await makeMigrator(db).migrateTo(decision.keep), NOTHING_TO_TAKE_DOWN);
    case "nothing-to-take-down":
      return did(NOTHING_TO_TAKE_DOWN);
    case "preview-down":
      return didNot(
        "Nothing was changed. This would take down, in this order:",
        ...decision.takesDown.map((name) => `  ${name}`),
        "What was stored in what they added can be lost. To go ahead:",
        `  migrate down ${decision.keep} --yes`,
      );
    case "refuse-newer-database":
      return didNot(
        `Nothing was changed: the database holds migrations this code doesn't know (${decision.unknown.join(", ")}). Run migrate from the newer code.`,
      );
    case "refuse-target-not-applied":
      return didNot(`Nothing was changed: ${decision.target} isn't an applied migration.`);
    case "refuse-only-applied":
      return didNot(`Nothing was changed: ${decision.only} is the only applied migration, and migrate always keeps the first.`);
  }
};

const decideAndCarryOut = async (db: Kysely<Database>, command: MigrateCommand) => {
  const schema = await readSchema(db);
  return carryOut(db, decideMigration(command, schema), schema);
};

export const runMigrateCommand = async (db: Kysely<Database>, args: readonly string[]): Promise<MigrateOutcome> => {
  const command = migrateCommandFrom(args);
  if (!command) return didNot(...USAGE);
  const running = changesTheSchema(command)
    ? underMigrationLock(db, (connection) => decideAndCarryOut(connection, command))
    : decideAndCarryOut(db, command);
  return running.catch((error: unknown) => {
    if (error instanceof SchemaUnreadable || error instanceof AnotherMigrateRunning) return didNot(error.message);
    throw error;
  });
};
