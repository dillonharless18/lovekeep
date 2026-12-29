import { errorNameOf } from "../logging/error-name";


const FOREIGN_KEY_VIOLATION = "23503";
const UNIQUE_VIOLATION = "23505";
const LOCK_NOT_AVAILABLE = "55P03";
const QUERY_CANCELED = "57014";

const hasPostgresCode = (error: unknown, code: string): error is { readonly code: string } =>
  typeof error === "object" && error !== null && "code" in error && error.code === code;

export const isForeignKeyViolation = (error: unknown) => hasPostgresCode(error, FOREIGN_KEY_VIOLATION);

export const isLockTimeout = (error: unknown) => hasPostgresCode(error, LOCK_NOT_AVAILABLE);

export const isStatementTimeout = (error: unknown) => hasPostgresCode(error, QUERY_CANCELED);

export const isUniqueViolation = (error: unknown, constraint: string) =>
  hasPostgresCode(error, UNIQUE_VIOLATION) && "constraint" in error && error.constraint === constraint;

const NO_ANSWER = "the database didn't answer in time";
const NO_TLS = "no TLS connection could be made";

const WORDS_FOR_ERRORS_WITHOUT_A_CODE: ReadonlyMap<string, string> = new Map([
  ["timeout exceeded when trying to connect", NO_ANSWER],
  ["timeout expired", NO_ANSWER],
  ["Connection terminated due to connection timeout", NO_ANSWER],
  ["Query read timeout", NO_ANSWER],
  ["The server does not support SSL connections", NO_TLS],
  ["There was an error establishing an SSL connection", NO_TLS],
  ["Connection terminated unexpectedly", "the connection was lost"],
]);

export const describeWithoutMessage = (error: unknown) => {
  const name = errorNameOf(error);
  if (typeof error === "object" && error !== null && "code" in error && typeof error.code === "string") return `${name} ${error.code}`;
  const words = error instanceof Error ? WORDS_FOR_ERRORS_WITHOUT_A_CODE.get(error.message) : undefined;
  return words ? `${name}: ${words}` : name;
};
