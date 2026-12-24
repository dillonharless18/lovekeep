const FOREIGN_KEY_VIOLATION = "23503";
const UNIQUE_VIOLATION = "23505";

const hasPostgresCode = (error: unknown, code: string): error is { readonly code: string } =>
  typeof error === "object" && error !== null && "code" in error && error.code === code;

export const isForeignKeyViolation = (error: unknown) => hasPostgresCode(error, FOREIGN_KEY_VIOLATION);

export const isUniqueViolation = (error: unknown, constraint: string) =>
  hasPostgresCode(error, UNIQUE_VIOLATION) && "constraint" in error && error.constraint === constraint;
