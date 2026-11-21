export type SessionStore = {
  readonly load: () => Promise<string | undefined>;
  readonly save: (sessionToken: string) => Promise<void>;
  readonly clear: () => Promise<void>;
};
