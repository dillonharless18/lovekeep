import { S3ServiceException } from "@aws-sdk/client-s3";

const NOT_FOUND = 404;
const CONFLICT = 409;
const PRECONDITION_FAILED = 412;
const SERVER_ERROR = 500;

const statusOf = (error: unknown) => (error instanceof S3ServiceException ? error.$metadata.httpStatusCode : undefined);

const codeOf = (error: Error) => ("code" in error && typeof error.code === "string" ? error.code : error.name);

export const isMissing = (error: unknown) =>
  error instanceof S3ServiceException && statusOf(error) === NOT_FOUND && error.name !== "NoSuchBucket";

export const failedCopyOf = (error: unknown): "not-copied" | "try-again" | "failed" => {
  if (isMissing(error) || statusOf(error) === PRECONDITION_FAILED) return "not-copied";
  return statusOf(error) === CONFLICT ? "try-again" : "failed";
};

export const failedMarkingOf = (error: unknown): "already-marked" | "try-again" | "failed" => {
  const status = statusOf(error);
  if (status === PRECONDITION_FAILED) return "already-marked";
  return status === undefined || status === CONFLICT || status >= SERVER_ERROR ? "try-again" : "failed";
};

// S3's own messages can name the object, and with it the Household and the Meeting, so only the error's name is passed on.
export const withoutIds = (error: unknown) => {
  const name = error instanceof Error ? codeOf(error) : "UnknownError";
  return Object.assign(new Error(`Audio storage failed: ${name}`), { name });
};
