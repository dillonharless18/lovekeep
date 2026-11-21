const FOREIGN_KEY_VIOLATION = "23503";

export const isForeignKeyViolation = (error: unknown) =>
  typeof error === "object" && error !== null && "code" in error && error.code === FOREIGN_KEY_VIOLATION;
