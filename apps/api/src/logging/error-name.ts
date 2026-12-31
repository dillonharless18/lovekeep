export const errorNameOf = (error: unknown) => (error instanceof Error ? error.name : "unknown");

export const errorCodeOf = (error: unknown) =>
  typeof error === "object" && error !== null && "code" in error && typeof error.code === "string" ? error.code : undefined;

export const errorNameAndCodeOf = (error: unknown) => [errorNameOf(error), errorCodeOf(error)].filter(Boolean).join(" ");
