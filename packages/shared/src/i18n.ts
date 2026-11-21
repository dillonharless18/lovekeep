import { z } from "zod";

export const translations = {
  en: {
    common: {
      unreachable: "We couldn't reach Kin. Please try again.",
      retry: "Try again",
    },
    onboarding: {
      title: "Kin",
      tagline: "A regular check-in for the two of you.",
      howItWorks: "How it works",
      steps: {
        topics: "Between meetings, either of you drops in things you want to talk about.",
        meet: "On the schedule you choose, you sit down together. One phone records while you just talk.",
        summary:
          "Afterwards, Kin sends a summary: what you decided, who's doing what, and the things worth remembering.",
        agenda: "The next meeting's agenda builds itself from what's still open.",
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
      yourEmail: "Your email (optional)",
      yourEmailHint: "For your own calendar invite.",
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
      schedule: "Meeting schedule",
      startMeeting: "Start a meeting now",
      meetingStarted: "Your meeting has started.",
    },
    schedule: {
      title: "Meeting schedule",
      intro:
        "Pick when you'll meet. You'll both get a calendar invite, and it keeps up with every change.",
      howOften: "How often",
      cadences: {
        weekly: "Every week",
        "every-2-weeks": "Every 2 weeks",
        "every-3-weeks": "Every 3 weeks",
        "every-4-weeks": "Every 4 weeks",
        monthly: "Once a month",
      },
      weekOfMonth: "Which week of the month",
      weeks: { first: "First", second: "Second", third: "Third", fourth: "Fourth", last: "Last" },
      weekday: "Day",
      time: "Time (24-hour, like 19:30)",
      save: "Save schedule",
      change: "Change schedule",
      cancel: "Cancel",
      timeInvalid: "Please enter the time as hours and minutes, like 19:30.",
      everyWeek: "Every {{weekday}} at {{time}}",
      everyNWeeks: "Every {{count}} weeks on {{weekday}} at {{time}}",
      monthly: "The {{week}} {{weekday}} of every month at {{time}}",
      ordinals: { first: "first", second: "second", third: "third", fourth: "fourth", last: "last" },
      timeZone: "Times are in {{timeZone}}.",
      upcoming: "Coming up",
      skipped: "Skipped",
      moved: "Moved",
      skip: "Skip",
      move: "Move",
      putBack: "Put back",
      skipLabel: "Skip the meeting on {{when}}",
      moveLabel: "Move the meeting on {{when}}",
      putBackLabel: "Put back the meeting on {{when}}",
      moveDate: "New date (like 2026-12-24)",
      moveTime: "New time (24-hour, like 19:30)",
      saveMove: "Move meeting",
      moveInvalid: "Please enter the date like 2026-12-24 and the time like 19:30.",
      invitesSent: "Calendar invites sent.",
      invitesNotSent:
        "Saved, but the calendar invites couldn't be sent. They'll go out with your next change.",
      noRecipients: "Add your emails under Edit names to get calendar invites.",
      invitesUnchanged: "Calendar invites are already up to date.",
      invitesOverBudget:
        "Saved, but the calendar invites weren't updated: you've changed the schedule a lot today. The limit resets within 24 hours, and your next change after that will update them.",
      tooFarAhead: "Pick a date within the next year.",
      occurrenceOver: "That meeting is already over.",
      moveToPast: "Pick a time that hasn't passed yet.",
      tooManyChanges: "That's a lot of changed meetings. Put some back first.",
      notAnOccurrence: "That meeting isn't on the schedule any more.",
      scheduleGone: "There's no meeting schedule any more. Set one to carry on.",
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
      signInAgainToDelete:
        "This phone is no longer signed in, so it couldn't delete anything. Sign in again to check your data and delete it.",
      signInAgain: "Sign in again",
      cancel: "Cancel",
    },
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
