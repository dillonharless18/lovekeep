export type Schema = {
  readonly applied: readonly string[];
  readonly pending: readonly string[];
  readonly unknown: readonly string[];
};

export const compareSchema = (known: readonly string[], applied: readonly string[]): Schema => ({
  applied: known.filter((name) => applied.includes(name)),
  pending: known.filter((name) => !applied.includes(name)),
  unknown: applied.filter((name) => !known.includes(name)),
});

export type MigrateCommand =
  | { readonly kind: "up" }
  | { readonly kind: "down"; readonly backTo?: string }
  | { readonly kind: "status" };

export const migrateCommandFrom = (args: readonly string[]): MigrateCommand | undefined => {
  const [kind, name, ...rest] = args;
  if (rest.length > 0) return undefined;
  if (kind === "down") return name === undefined ? { kind } : { kind, backTo: name };
  if ((kind === "up" || kind === "status") && name === undefined) return { kind };
  return undefined;
};

export type MigrationRefusal =
  | { readonly reason: "database-is-newer"; readonly unknown: readonly string[] }
  | { readonly reason: "target-not-applied"; readonly target: string };

export const refusalOf = (command: MigrateCommand, schema: Schema): MigrationRefusal | undefined => {
  if (command.kind === "status") return undefined;
  if (schema.unknown.length > 0) return { reason: "database-is-newer", unknown: schema.unknown };
  if (command.kind === "down" && command.backTo !== undefined && !schema.applied.includes(command.backTo)) {
    return { reason: "target-not-applied", target: command.backTo };
  }
  return undefined;
};
