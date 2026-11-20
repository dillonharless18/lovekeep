import { z } from "zod";

// Every user-facing string, keyed by language. The app and server-sent
// messages both read from here; nothing user-facing is hard-coded.
export const translations = {
  en: {
    common: {
      unreachable: "We couldn't reach Kin. Please try again.",
      retry: "Try again",
    },
    onboarding: {
      title: "Kin",
      tagline: "A weekly check-in for the two of you.",
      howItWorks: "How it works",
      steps: {
        topics: "During the week, either of you drops in things you want to talk about.",
        meet: "Once a week, you sit down together. One phone records while you just talk.",
        summary:
          "Afterwards, Kin sends a summary: what you decided, who's doing what, and the things worth remembering.",
        agenda: "Next week's agenda builds itself from what's still open.",
      },
      privacyTitle: "Your conversations stay yours",
      privacy: {
        consent: "Kin only records after you both say it's OK, every single time.",
        deletion:
          "Recordings are deleted once they've been transcribed, unless you choose to keep them.",
        training: "What you say is never used to train AI models.",
      },
      notTherapy: "Kin is a planning and connection tool. It isn't therapy or counseling.",
      getStarted: "Get started",
    },
    signIn: {
      title: "Sign in",
      body: "Sign in so your meetings, summaries and memories are kept safe in your account.",
      withApple: "Sign in with Apple",
      withGoogle: "Sign in with Google",
      failed: "Sign in didn't work. Please try again.",
      unavailable: "Sign-in isn't available on this device.",
    },
    household: {
      setupTitle: "Set up Kin",
      editTitle: "Your names",
      yourName: "Your name",
      partnerName: "Your partner's name",
      partnerEmail: "Your partner's email (optional)",
      partnerEmailHint:
        "We'll send them the calendar invite for your meetings. They don't need the app.",
      language: "Language",
      languages: { en: "English" },
      continue: "Continue",
      save: "Save",
      namesRequired: "Please enter both names.",
      nameTooLong: "Names can be at most {{max}} characters.",
      emailInvalid: "That email address doesn't look right.",
    },
    home: {
      welcome: "Welcome, {{you}} & {{partner}}",
      editHousehold: "Edit names",
      yourData: "Your data",
    },
    topics: {
      title: "To talk about",
      empty: "Nothing to talk about yet. Add whatever's on your mind.",
      newTopic: "New topic",
      newTopicPlaceholder: "Something to talk about",
      add: "Add",
      addPrivate: "Make it private",
      privateHint:
        "A private topic is kept out of notifications, calendar invites and agenda previews until your meeting starts.",
      private: "Private",
      editTopic: "Edit topic",
      edit: "Edit",
      editLabel: "Edit “{{topic}}”",
      remove: "Remove",
      removeLabel: "Remove “{{topic}}”",
      moveUp: "Up",
      moveUpLabel: "Move “{{topic}}” up",
      moveDown: "Down",
      moveDownLabel: "Move “{{topic}}” down",
      save: "Save",
      cancel: "Cancel",
      textRequired: "Type something to talk about first.",
      textTooLong: "A topic can be at most {{max}} characters.",
      inboxFull: "Your list is full. Remove a topic you've talked about to add another.",
    },
    yourData: {
      title: "Your data",
      exportTitle: "Export",
      exportBody:
        "Get everything Kin keeps for the two of you as one file, to save or send wherever you like.",
      export: "Export our data",
      shareFailed: "This phone couldn't share the file.",
      exportRateLimited: "You've exported a few times just now. Please wait a minute and try again.",
      deleteTitle: "Delete account",
      deleteBody:
        "Delete your account and everything Kin keeps for the two of you, on every phone.",
      delete: "Delete account",
      confirmTitle: "Delete everything?",
      confirmBody:
        "Your names and everything else in Kin are deleted for good, and this phone is signed out. This can't be undone. If you'd like a copy, export your data first.",
      confirmDelete: "Delete everything",
      cancel: "Cancel",
    },
    // Sent by email, with the calendar invite attached.
    calendarInvite: {
      title: "Kin meeting",
      description: "Your Kin meeting. Open Kin to see what's on the agenda.",
      requestSubject: "Your Kin meetings",
      requestBody:
        "Hi {{names}},\n\nYour Kin meetings are in the attached calendar invite. The next one is {{next}}.\n\nOpen the invite to add them to your calendar. When the schedule changes, a new invite updates it.",
      requestBodyNoNext:
        "Hi {{names}},\n\nYour Kin meetings are in the attached calendar invite.\n\nOpen the invite to add them to your calendar. When the schedule changes, a new invite updates it.",
      cancelSubject: "Your Kin meetings are cancelled",
      cancelBody:
        "Hi {{names}},\n\nYou won't get Kin meeting invites at this address any more. Open the attached invite to take the meetings off your calendar.",
    },
  },
} as const;

export type Language = keyof typeof translations;

export const Language = z.enum(
  Object.keys(translations) as [Language, ...Language[]],
);
