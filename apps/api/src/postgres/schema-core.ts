export type Schema = {
  readonly applied: readonly string[];
  readonly pending: readonly string[];
  readonly unknown: readonly string[];
};

export const compareSchema = (known: readonly string[], applied: readonly string[]): Schema => ({
  applied: applied.filter((name) => known.includes(name)),
  pending: known.filter((name) => !applied.includes(name)),
  unknown: applied.filter((name) => !known.includes(name)),
});

export type MigrateCommand =
  | { readonly kind: "up" }
  | { readonly kind: "down"; readonly keep?: string; readonly confirmed: boolean }
  | { readonly kind: "status" };

const CONFIRMED = "--yes";

export const migrateCommandFrom = ([kind, ...rest]: readonly string[]): MigrateCommand | undefined => {
  if (kind === "up" || kind === "status") return rest.length === 0 ? { kind } : undefined;
  if (kind !== "down") return undefined;
  const flags = rest.filter((arg) => arg.startsWith("--"));
  const [keep, ...otherNames] = rest.filter((arg) => !arg.startsWith("--"));
  if (otherNames.length > 0 || flags.length > 1 || flags.some((flag) => flag !== CONFIRMED)) return undefined;
  return { kind, confirmed: flags.length === 1, ...(keep === undefined ? {} : { keep }) };
};

export type MigrateDecision =
  | { readonly kind: "show-status" }
  | { readonly kind: "apply-pending" }
  | { readonly kind: "nothing-to-take-down" }
  | { readonly kind: "preview-down"; readonly keep: string; readonly takesDown: readonly string[] }
  | { readonly kind: "take-down"; readonly keep: string }
  | { readonly kind: "refuse-newer-database"; readonly unknown: readonly string[] }
  | { readonly kind: "refuse-target-not-applied"; readonly target: string }
  | { readonly kind: "refuse-only-applied"; readonly only: string };

export const changesTheSchema = (command: MigrateCommand) =>
  command.kind === "up" || (command.kind === "down" && command.confirmed && command.keep !== undefined);

const decideDownByOne = (applied: readonly string[]): MigrateDecision => {
  const [last, keep] = applied.toReversed();
  if (last === undefined) return { kind: "nothing-to-take-down" };
  return keep === undefined ? { kind: "refuse-only-applied", only: last } : { kind: "preview-down", keep, takesDown: [last] };
};

const decideDownTo = (keep: string, confirmed: boolean, applied: readonly string[]): MigrateDecision => {
  if (!applied.includes(keep)) return { kind: "refuse-target-not-applied", target: keep };
  const takesDown = applied.slice(applied.indexOf(keep) + 1).toReversed();
  if (takesDown.length === 0) return { kind: "nothing-to-take-down" };
  return confirmed ? { kind: "take-down", keep } : { kind: "preview-down", keep, takesDown };
};

export const decideMigration = (command: MigrateCommand, { applied, unknown }: Schema): MigrateDecision => {
  if (command.kind === "status") return { kind: "show-status" };
  if (unknown.length > 0) return { kind: "refuse-newer-database", unknown };
  if (command.kind === "up") return { kind: "apply-pending" };
  return command.keep === undefined ? decideDownByOne(applied) : decideDownTo(command.keep, command.confirmed, applied);
};

export type StartDecision =
  | { readonly start: true; readonly unknown: readonly string[] }
  | { readonly start: false; readonly missing: readonly string[] };

export const decideStart = ({ pending, unknown }: Schema): StartDecision =>
  pending.length > 0 ? { start: false, missing: pending } : { start: true, unknown };

const UNKNOWN_NAMES_SHOWN = 3;

export const unknownMigrationsLine = (unknown: readonly string[]) => {
  const names = unknown.slice(0, UNKNOWN_NAMES_SHOWN).map((name) => JSON.stringify(name)).join(", ");
  const more = unknown.length > UNKNOWN_NAMES_SHOWN ? ` and ${unknown.length - UNKNOWN_NAMES_SHOWN} more` : "";
  return `The database holds ${unknown.length} ${unknown.length === 1 ? "migration" : "migrations"} this server doesn't know: ${names}${more}`;
};
