// Every user-facing string, keyed by language. The app and server-sent
// messages both read from here; nothing user-facing is hard-coded.
export const translations = {
  en: {
    home: {
      loading: "Loading…",
      welcome: "Welcome, {{first}} & {{second}}",
      unreachable: "We couldn't reach Huddle. Please try again.",
    },
  },
} as const;

export type Language = keyof typeof translations;
