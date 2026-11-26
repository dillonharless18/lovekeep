export const errorNameOf = (error: unknown) => (error instanceof Error ? error.name : "unknown");
