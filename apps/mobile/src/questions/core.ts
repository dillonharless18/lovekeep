const LABELS = {
  "delete-action-item": { safe: "actionItems.keep", destructive: "actionItems.deleteConfirm" },
  "delete-important-date": { safe: "importantDates.keep", destructive: "importantDates.removeConfirm" },
  "remove-topic": { safe: "topics.keep", destructive: "topics.removeConfirm" },
  "delete-household": { safe: "yourData.cancel", destructive: "yourData.confirmDelete" },
  "leave-household": { safe: "yourData.stay", destructive: "yourData.leave" },
  "discard-while-recording": { safe: "record.keepRecording", destructive: "record.discardConfirm" },
  "discard-held-recording": { safe: "record.keepHeldRecording", destructive: "record.discardConfirm" },
  "leave-during-upload": { safe: "record.stayHere", destructive: "record.leaveUploadConfirm" },
  "cancel-join-code": { safe: "invite.keepCode", destructive: "invite.cancelConfirm" },
  "decline-join": { safe: "invite.goBack", destructive: "invite.declineConfirm" },
  "replace-join-code": { safe: "invite.keepCode", destructive: "invite.newCodeConfirm" },
  "end-meeting": { safe: "home.keepMeeting", destructive: "home.endMeetingConfirm" },
  "sign-in-again": { safe: "yourData.notYet", destructive: "yourData.signInAgain" },
  "sign-out": { safe: "yourData.staySignedIn", destructive: "yourData.signOut" },
} as const satisfies Record<string, { readonly safe: string; readonly destructive: string }>;

export type QuestionAsked = keyof typeof LABELS;

export type Answer = {
  readonly kind: "safe" | "destructive";
  readonly label: (typeof LABELS)[QuestionAsked]["safe" | "destructive"];
};

export const answersTo = (question: QuestionAsked): readonly Answer[] => [
  { kind: "safe", label: LABELS[question].safe },
  { kind: "destructive", label: LABELS[question].destructive },
];

const CONFIRMATION_COUNTS_AFTER_MS = 1000;

export const confirmationCounts = (askedAt: Date, now: Date): boolean =>
  now.getTime() - askedAt.getTime() >= CONFIRMATION_COUNTS_AFTER_MS;
