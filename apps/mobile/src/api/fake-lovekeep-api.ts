import {
  ActionItemId,
  keepsAudioAfter,
  MAX_PROCESSING_ATTEMPTS,
  changeOccurrence,
  changesEmail,
  EXPORTS_PER_MINUTE,
  formatJoinCode,
  HOUSEHOLD_EDITS_PER_MINUTE,
  HOUSEHOLD_INVITE_LIFETIME_MS,
  HOUSEHOLD_INVITES_PER_HOUR,
  HouseholdId,
  ImportantDateId,
  JOIN_CODE_LENGTH,
  joinCodeFrom,
  JoinCodeToRedeem,
  MAX_DEVICE_TOKENS_PER_MEMBER,
  MAX_IMPORTANT_DATES,
  MAX_OPEN_ACTION_ITEMS_ADDED_BY_HAND,
  MAX_STORED_ACTION_ITEMS_ADDED_BY_HAND,
  err,
  MAX_OPEN_TOPICS,
  MAX_AUDIO_BYTES,
  MAX_MEETINGS_PER_DAY,
  isRecordedStatus,
  LONGEST_MEETING_SECONDS,
  MeetingId,
  PAST_MEETINGS_PAGE_SIZE,
  UPLOAD_SLOT_LIFETIME_MS,
  OPEN_SLOT_ENDS_AFTER_MS,
  LoveLanguages,
  maySetLoveLanguagesOf,
  MemberId,
  NewTopic,
  nextMeeting,
  ok,
  readJoinCode,
  REDEEMS_PER_HOUR,
  setRecurrence,
  todayFor,
  toMeetingScheduleView,
  TopicChanges,
  TopicId,
  TopicOrder,
  upcomingImportantDates,
  WaitingJoinId,
  WAITING_JOIN_WITHDRAWALS_PER_HOUR,
  type ActionItemView,
  type ListedActionItemView,
  type AgendaMeeting,
  type DeviceToken,
  type HouseholdChanges,
  type HouseholdInviteErrors,
  type HouseholdView,
  type ImportantDateView,
  type IdentityProvider,
  type InviteDelivery,
  type JoinCode,
  type MeetingRecurrence,
  type MeetingScheduleSaved,
  type MeetingErrors,
  PhoneId,
  type MeetingHeldOn,
  type MeetingView,
  type ProcessingFailureReason,
  type MemberView,
  type NewActionItem,
  type SummaryView,
  type Transcript,
  type UploadSlotView,
  type TopicErrors,
  type TopicView,
  type Result,
} from "@lovekeep/shared";
import type { RequestFailure } from "../session/core";
import type { LovekeepApi } from "./ports";

type SessionToken = string;
type IdentityToken = string;

const A_DAY_MS = 24 * 60 * 60_000;

const stillProcessing = (meeting: MeetingView) => meeting.status === "uploaded" || meeting.status === "processing";

type RetryRefusal = Extract<MeetingErrors["retryProcessing"], "meeting-not-failed" | "too-many-attempts" | "audio-gone">;

const retryRefusalOf = (meeting: MeetingView, attempts: number): RetryRefusal | undefined => {
  if (meeting.status !== "failed") return "meeting-not-failed";
  if (meeting.failureReason === "too-many-attempts" || attempts >= MAX_PROCESSING_ATTEMPTS) return "too-many-attempts";
  if (meeting.failureReason && !keepsAudioAfter(meeting.failureReason)) return "audio-gone";
  return undefined;
};

type HeldMember = Pick<MemberView, "id" | "name" | "email" | "loveLanguages"> & { readonly identity?: IdentityToken };

type HeldTopic = Omit<TopicView, "private"> & { readonly privateSince: string | null; readonly addedAt: string };

type HeldReveal = { readonly meetingId: MeetingId; readonly memberId: MemberId; readonly givenAt: string };

type HeldHouseholdInvite = {
  readonly joinCode: JoinCode;
  readonly expiresAt: Date;
  readonly waitingJoin?: { readonly id: WaitingJoinId; readonly joiner: IdentityToken; readonly redeemedAt: Date };
};

type HeldHousehold = Pick<HouseholdView, "id" | "language" | "timeZone"> & {
  readonly members: readonly HeldMember[];
  readonly topics: readonly HeldTopic[];
  readonly importantDates: readonly ImportantDateView[];
  readonly actionItemsAddedByHand: readonly ActionItemView[];
  readonly actionItemsDone: readonly ActionItemId[];
  readonly chosenOwners: ReadonlyMap<ActionItemId, MemberId>;
  readonly meetings: readonly MeetingView[];
  readonly reveals: readonly HeldReveal[];
  readonly recurrence?: MeetingRecurrence;
  readonly calendarInviteHeld?: string | undefined;
  readonly householdInvite?: HeldHouseholdInvite | undefined;
};

type InvitingHousehold = HeldHousehold & { readonly householdInvite: HeldHouseholdInvite };

type Caller = { readonly identity: IdentityToken; readonly household: HeldHousehold; readonly you: MemberId };

const isInviting = (household: HeldHousehold): household is InvitingHousehold => household.householdInvite !== undefined;

const withoutWaitingJoin = (household: InvitingHousehold): HeldHousehold => {
  const { joinCode, expiresAt } = household.householdInvite;
  return { ...household, householdInvite: { joinCode, expiresAt } };
};

const linkedIdentitiesOf = ({ members }: HeldHousehold) => members.flatMap(({ identity }) => identity ?? []);

const changesMemberOutsideHousehold = ({ members }: HeldHousehold, changes: HouseholdChanges) => {
  const memberIds = new Set(members.map(({ id }) => id));
  return changes.members.some(({ id }) => !memberIds.has(id));
};

const changesAnotherLinkedMembersEmail = ({ members }: HeldHousehold, viewer: IdentityToken, changes: HouseholdChanges) =>
  members.some(({ id, email, identity }) => {
    const change = changes.members.find((candidate) => candidate.id === id);
    return change !== undefined && identity !== undefined && identity !== viewer && changesEmail(email, change.email);
  });

const withMemberChanges = (member: HeldMember, changes: HouseholdChanges): HeldMember => {
  const change = changes.members.find(({ id }) => id === member.id);
  if (!change) return member;
  const { email: previous, ...withoutEmail } = member;
  const email = change.email === undefined ? previous : change.email;
  return {
    ...withoutEmail,
    name: change.name ?? member.name,
    ...(email ? { email } : {}),
  };
};

const toHouseholdView = ({ id, language, timeZone, members }: HeldHousehold, viewer: IdentityToken): HouseholdView => ({
  id,
  language,
  timeZone,
  members: members.map(({ identity, ...member }) => ({
    ...member,
    linked: identity !== undefined,
    you: identity === viewer,
  })),
});

const isMemberOf = (household: HeldHousehold, memberId: MemberId) => household.members.some(({ id }) => id === memberId);

const isRevealed = (topic: HeldTopic, { reveals }: HeldHousehold) =>
  topic.privateSince === null ||
  reveals.some(({ memberId, givenAt }) => memberId === topic.author && topic.privateSince !== null && topic.privateSince <= givenAt);

const topicIsVisible = (household: HeldHousehold, you: MemberId) => (topic: HeldTopic) =>
  topic.author === you || isRevealed(topic, household);

const topicsVisibleTo = ({ household, you }: Pick<Caller, "household" | "you">) => household.topics.filter(topicIsVisible(household, you));

const topicsRevealedToAll = (household: HeldHousehold) => household.topics.filter((topic) => isRevealed(topic, household));

const withReveal = (household: HeldHousehold, reveal: HeldReveal): HeldHousehold => {
  const isSame = ({ meetingId, memberId }: HeldReveal) => meetingId === reveal.meetingId && memberId === reveal.memberId;
  const givenAt = [reveal.givenAt, ...household.reveals.filter(isSame).map((earlier) => earlier.givenAt)].toSorted().at(-1) ?? reveal.givenAt;
  return { ...household, reveals: [...household.reveals.filter((stored) => !isSame(stored)), { ...reveal, givenAt }] };
};

const toTopicView = ({ id, text, privateSince, author }: HeldTopic): TopicView => ({
  id,
  text,
  private: privateSince !== null,
  author,
});

type AddTopicRefusal = Exclude<TopicErrors["add"], "household-not-set-up">;

const addTopicRefusalOf = (
  { household, you }: Caller,
  newTopic: NewTopic,
  author: MemberId,
): AddTopicRefusal | undefined => {
  if (!isMemberOf(household, author)) return "member-not-in-household";
  if (newTopic.private && author !== you) return "not-topic-author";
  if (household.topics.length >= MAX_OPEN_TOPICS) return "topic-inbox-full";
  return undefined;
};

const switchesPrivacy = ({ privateSince }: HeldTopic, changes: TopicChanges) =>
  changes.private !== undefined && changes.private !== (privateSince !== null);

const withChanges = (topic: HeldTopic, changes: TopicChanges, now: Date): HeldTopic => ({
  ...topic,
  text: changes.text ?? topic.text,
  ...(switchesPrivacy(topic, changes) ? { privateSince: changes.private ? now.toISOString() : null } : {}),
});

const makeAttemptLimit = (max: number) => {
  const attempts = new Map<IdentityToken, number>();
  return (identity: IdentityToken): Result<void, "rate-limited"> => {
    const made = (attempts.get(identity) ?? 0) + 1;
    attempts.set(identity, made);
    return made > max ? err("rate-limited") : ok(undefined);
  };
};

const A_PHONE = PhoneId.parse("a1000000-0000-4000-8000-000000000001");

export const makeFakeLovekeepApi = (options: { readonly now?: () => Date } = {}) => {
  const now = options.now ?? (() => new Date("2026-11-01T09:30:00.000Z"));
  const households = new Map<HouseholdId, HeldHousehold>();
  const hold = (household: HeldHousehold) => {
    households.set(household.id, household);
  };
  const householdLinkedTo = (identity: IdentityToken) =>
    [...households.values()].find((household) => linkedIdentitiesOf(household).includes(identity));
  const summariesByMeeting = new Map<MeetingId, { readonly summary: SummaryView; readonly transcript: Transcript }>();
  const meetingIsInProgress = (meeting: MeetingView) => meeting.status === "in-progress";
  const recordingsDiscarded = new Set<MeetingId>();
  const awaitsRecording = (meeting: MeetingView) =>
    meetingIsInProgress(meeting) ||
    (meeting.status === "ended" && meeting.consent !== null && !recordingsDiscarded.has(meeting.id));
  const meetingOf = ({ meetings }: HeldHousehold, meetingId: MeetingId) =>
    meetings.find((meeting) => meeting.id === meetingId);
  const startedOn = new Map<MeetingId, { readonly memberId: MemberId; readonly phoneId: PhoneId }>();
  const holderOf = ({ household, you }: Caller, meeting: MeetingView, phoneId: PhoneId): MeetingHeldOn => {
    const started = startedOn.get(meeting.id);
    const partner = household.members.find(({ id }) => id !== you && id === started?.memberId);
    if (partner) return { kind: "partners-phone", name: partner.name };
    return { kind: started && awaitsRecording(meeting) && started.phoneId !== phoneId ? "your-other-phone" : "this-phone" };
  };
  const recordingPhoneRefusal = (caller: Caller, meeting: MeetingView, phoneId: PhoneId) => {
    if (!meeting.consent) return "consent-missing" as const;
    if (meeting.consent.recordingMemberId !== caller.you) return "not-recording-member" as const;
    return holderOf(caller, meeting, phoneId).kind === "your-other-phone" ? ("not-recording-phone" as const) : undefined;
  };
  const otherPhoneRefusal = (caller: Caller, meeting: MeetingView, phoneId: PhoneId) => {
    const holder = holderOf(caller, meeting, phoneId);
    if (holder.kind === "this-phone") return undefined;
    return holder.kind === "partners-phone" ? ("on-partners-phone" as const) : ("on-your-other-phone" as const);
  };
  const seenBy = (caller: Caller, meeting: MeetingView, phoneId: PhoneId): MeetingView => {
    const heldOn = holderOf(caller, meeting, phoneId);
    return {
      ...meeting,
      ...(meetingIsInProgress(meeting) ? { heldOn } : {}),
      ...(awaitsRecording(meeting) && heldOn.kind === "this-phone" ? { uploadSlotNumber: slotNumberOf(meeting.id) } : {}),
    };
  };
  const meetingInProgressOf = ({ meetings }: HeldHousehold) => meetings.find((meeting) => meetingIsInProgress(meeting));
  const replaceMeeting = (household: HeldHousehold, changed: MeetingView) => {
    hold({ ...household, meetings: household.meetings.map((meeting) => (meeting.id === changed.id ? changed : meeting)) });
  };
  const slotsIssued = new Map<string, { readonly meetingId: MeetingId; readonly expiresAt: Date; readonly closed?: true }>();
  const slotNumbers = new Map<MeetingId, number>();
  const slotNumberOf = (id: MeetingId) => slotNumbers.get(id) ?? 0;
  const moveToNextSlotNumber = (id: MeetingId) => {
    const next = slotNumberOf(id) + 1;
    slotNumbers.set(id, next);
    return next;
  };
  const recordingNumbers = new Map<MeetingId, number>();
  const recordingNumberOf = (id: MeetingId) => recordingNumbers.get(id) ?? 0;
  const uploadSlotIsOpen = ({ id }: MeetingView) =>
    [...slotsIssued.values()].some(({ meetingId, expiresAt, closed }) => meetingId === id && !closed && expiresAt > now());
  const discardUpload = (id: MeetingId) => {
    audioByMeeting.delete(id);
    for (const [url, issued] of slotsIssued) if (issued.meetingId === id) slotsIssued.set(url, { ...issued, closed: true });
  };
  const refuseAndDiscardUpload = (id: MeetingId, reason: "no-entitlement" | "audio-too-large") => {
    discardUpload(id);
    moveToNextSlotNumber(id);
    return err(reason);
  };
  const issueUploadSlot = (meetingId: MeetingId, recordingNumber: number | undefined): UploadSlotView => {
    const expiresAt = new Date(now().getTime() + UPLOAD_SLOT_LIFETIME_MS);
    const url = `https://audio.fake-lovekeep-api.invalid/${meetingId}?slot=${slotsIssued.size + 1}`;
    const slotNumber = moveToNextSlotNumber(meetingId);
    slotsIssued.set(url, { meetingId, expiresAt });
    const isForOneBegun = recordingNumber !== undefined && recordingNumber < slotNumber;
    recordingNumbers.set(meetingId, isForOneBegun ? Math.max(recordingNumber, recordingNumberOf(meetingId)) : slotNumber);
    return { slotNumber, url, method: "PUT", headers: { "x-ms-blob-type": "BlockBlob" }, expiresAt: expiresAt.toISOString() };
  };
  const isOverdue = (meeting: MeetingView) => {
    const lastedMs = now().getTime() - new Date(meeting.startedAt).getTime();
    const endsAfterMs = uploadSlotIsOpen(meeting) ? OPEN_SLOT_ENDS_AFTER_MS : LONGEST_MEETING_SECONDS * 1000;
    return meetingIsInProgress(meeting) && lastedMs >= endsAfterMs;
  };
  const endOverdueMeetingFor = (identity: IdentityToken) => {
    const household = householdLinkedTo(identity);
    const overdue = household?.meetings.find(isOverdue);
    if (household && overdue) replaceMeeting(household, { ...overdue, status: "ended" });
  };
  const withoutSubscription = new Set<HouseholdId>();
  const lacksEntitlement = (household: HeldHousehold, meetingId: MeetingId) =>
    withoutSubscription.has(household.id) &&
    household.meetings.some(({ id, status }) => id !== meetingId && isRecordedStatus(status) && status !== "failed");
  const someHouseholdHolds = (meetingId: MeetingId) =>
    [...households.values()].some((household) => meetingOf(household, meetingId) !== undefined);
  const audioByMeeting = new Map<MeetingId, number>();
  const processingAttemptsByMeeting = new Map<MeetingId, number>();
  const meetingsCountedInADay = ({ meetings }: HeldHousehold, upTo = now().toISOString()) =>
    meetings.filter(
      ({ id, consent, startedAt }) =>
        consent && !recordingsDiscarded.has(id) && startedAt <= upTo && new Date(startedAt).getTime() >= now().getTime() - A_DAY_MS,
    ).length;
  const identityTokens = new Map<IdentityToken, IdentityProvider>();
  const sessions = new Map<SessionToken, IdentityToken>();
  let unreachable: boolean | ReadonlySet<keyof LovekeepApi> = false;
  const cannotReach = (call: keyof LovekeepApi) =>
    unreachable === true || (unreachable !== false && unreachable.has(call));
  const exportedAt = "2026-11-01T09:30:00.000Z";
  const limitHouseholdEdits = makeAttemptLimit(HOUSEHOLD_EDITS_PER_MINUTE);
  const limitExports = makeAttemptLimit(EXPORTS_PER_MINUTE);
  const devicesByIdentityToken = new Map<IdentityToken, readonly DeviceToken[]>();
  const devicesOf = (identity: IdentityToken) => devicesByIdentityToken.get(identity) ?? [];
  let issued = 0;
  const nextUuid = () =>
    `00000000-0000-4000-8000-${String(++issued).padStart(12, "0")}`;

  let joinCodesMade = 0;
  const limitInvites = makeAttemptLimit(HOUSEHOLD_INVITES_PER_HOUR);
  const limitRedeems = makeAttemptLimit(REDEEMS_PER_HOUR);
  const limitWithdrawals = makeAttemptLimit(WAITING_JOIN_WITHDRAWALS_PER_HOUR);
  const isLive = ({ expiresAt }: HeldHouseholdInvite) => now() < expiresAt;
  const invitingHouseholds = () => [...households.values()].filter(isInviting);
  const householdAwaitedBy = (joiner: IdentityToken) =>
    invitingHouseholds().find(({ householdInvite }) => householdInvite.waitingJoin?.joiner === joiner);
  const householdStillAwaitedBy = (joiner: IdentityToken) => {
    const awaited = householdAwaitedBy(joiner);
    return awaited && isLive(awaited.householdInvite) ? awaited : undefined;
  };
  const isWaiting = (joiner: IdentityToken) => householdStillAwaitedBy(joiner) !== undefined;
  const endWaitOf = (joiner: IdentityToken) => {
    const awaited = householdAwaitedBy(joiner);
    if (awaited) hold(withoutWaitingJoin(awaited));
  };
  const endAccessOf = (identity: IdentityToken) => {
    endWaitOf(identity);
    devicesByIdentityToken.delete(identity);
    for (const [token, owner] of [...sessions]) if (owner === identity) sessions.delete(token);
  };
  const householdToJoin = (
    joiner: IdentityToken,
    joinCode: JoinCode,
  ): Result<InvitingHousehold, HouseholdInviteErrors["redeem"]> => {
    const inviting = invitingHouseholds().find(({ householdInvite }) => householdInvite.joinCode === joinCode);
    const own = householdLinkedTo(joiner);
    if (own) return err(own.id === inviting?.id ? "already-in-this-household" : "household-already-set-up");
    const awaited = householdStillAwaitedBy(joiner);
    if (awaited && awaited.id !== inviting?.id) return err("already-waiting-to-join");
    if (!inviting || !isLive(inviting.householdInvite)) return err("join-code-not-valid");
    const { waitingJoin } = inviting.householdInvite;
    return waitingJoin && waitingJoin.joiner !== joiner ? err("join-code-not-valid") : ok(inviting);
  };
  const waitOn = (inviting: InvitingHousehold, joiner: IdentityToken) => {
    if (inviting.householdInvite.waitingJoin?.joiner === joiner) return;
    endWaitOf(joiner);
    hold({
      ...inviting,
      householdInvite: {
        ...inviting.householdInvite,
        waitingJoin: { id: WaitingJoinId.parse(nextUuid()), joiner, redeemedAt: now() },
      },
    });
  };
  const waitingJoinToAnswer = (call: "confirmWaitingJoin" | "declineWaitingJoin", sessionToken: SessionToken, id: WaitingJoinId) => {
    const found = householdOf(call, sessionToken);
    if (!found.ok) return found;
    const { household } = found.value;
    if (!isInviting(household) || household.householdInvite.waitingJoin?.id !== id) return err("no-waiting-join");
    return ok({ household, joiner: household.householdInvite.waitingJoin.joiner });
  };

  const actionItemViewOf = (id: ActionItemId, { text, owner, dueOn }: NewActionItem): ActionItemView => ({
    id,
    text,
    owner: { kind: "member", memberId: owner },
    dueOn,
  });
  const listedByHand = (actionItem: ActionItemView): ListedActionItemView => ({ ...actionItem, addedByHand: true });
  const isOpenIn = ({ actionItemsDone }: HeldHousehold) => ({ id }: Pick<ActionItemView, "id">) => !actionItemsDone.includes(id);
  const withChosenOwnerIn = ({ chosenOwners }: HeldHousehold) => (actionItem: ActionItemView): ActionItemView => {
    const memberId = chosenOwners.get(actionItem.id);
    return memberId ? { ...actionItem, owner: { kind: "member", memberId } } : actionItem;
  };
  const actionItemsOf = (household: HeldHousehold): readonly ListedActionItemView[] => [
    ...household.meetings
      .flatMap(({ id }) => summariesByMeeting.get(id)?.summary.actionItems ?? [])
      .map(withChosenOwnerIn(household))
      .map((actionItem) => ({ ...actionItem, addedByHand: false })),
    ...household.actionItemsAddedByHand.map(listedByHand),
  ];

  const signedInAs = (
    call: keyof LovekeepApi,
    sessionToken: SessionToken,
  ): Result<IdentityToken, RequestFailure> => {
    if (cannotReach(call)) return err("unreachable");
    const identity = sessions.get(sessionToken);
    return identity ? ok(identity) : err("signed-out");
  };

  const summaryOf = (call: keyof LovekeepApi, sessionToken: SessionToken, meetingId: MeetingId) => {
    const found = householdOf(call, sessionToken);
    if (!found.ok) return found;
    const meeting = meetingOf(found.value.household, meetingId);
    if (!meeting) return err("meeting-not-found");
    const summarized = summariesByMeeting.get(meetingId);
    return meeting.status === "summarized" && summarized ? ok({ ...summarized, household: found.value.household }) : err("not-summarized");
  };

  const recordingMeetingOf = (call: keyof LovekeepApi, sessionToken: SessionToken, meetingId: MeetingId, phoneId: PhoneId) => {
    const found = householdOf(call, sessionToken);
    if (!found.ok) return found;
    const { household } = found.value;
    const meeting = meetingOf(household, meetingId);
    if (!meeting) return err("meeting-not-found");
    const refusal = recordingPhoneRefusal(found.value, meeting, phoneId);
    return refusal ? err(refusal) : ok({ household, meeting });
  };

  const callerLinkedAs = (identity: IdentityToken): Result<Caller, "household-not-set-up"> => {
    endOverdueMeetingFor(identity);
    const household = householdLinkedTo(identity);
    const you = household?.members.find((member) => member.identity === identity);
    return household && you ? ok({ identity, household, you: you.id }) : err("household-not-set-up");
  };

  const householdOf = (
    call: keyof LovekeepApi,
    sessionToken: SessionToken,
  ): Result<Caller, RequestFailure | "household-not-set-up"> => {
    const identity = signedInAs(call, sessionToken);
    return identity.ok ? callerLinkedAs(identity.value) : identity;
  };

  const actionItemHeld = (call: keyof LovekeepApi, sessionToken: SessionToken, id: ActionItemId) => {
    const found = householdOf(call, sessionToken);
    if (!found.ok) return found;
    const { household } = found.value;
    return actionItemsOf(household).some((each) => each.id === id) ? ok(household) : err("action-item-not-found");
  };

  const addedByHandHeld = (call: keyof LovekeepApi, sessionToken: SessionToken, id: ActionItemId) => {
    const found = householdOf(call, sessionToken);
    if (!found.ok) return found;
    const { household } = found.value;
    const listed = actionItemsOf(household).find((each) => each.id === id);
    if (!listed) return err("action-item-not-found");
    return listed.addedByHand ? ok({ household }) : err("action-item-from-a-meeting");
  };

  let householdChangesMeanwhile = false;
  let troubledDelivery: "not-sent" | "over-budget" | undefined;
  const keepSchedule = (household: HeldHousehold, recurrence: MeetingRecurrence): InviteDelivery => {
    const recipients = household.members.flatMap(({ name, email }) =>
      email ? [{ address: email.toLowerCase(), name }] : [],
    );
    const invite = JSON.stringify({ recurrence, timeZone: household.timeZone, recipients });
    if (household.calendarInviteHeld === invite) {
      hold({ ...household, recurrence });
      return "unchanged";
    }
    const delivery = recipients.length === 0 ? "no-recipients" : (troubledDelivery ?? "sent");
    hold({ ...household, recurrence, calendarInviteHeld: delivery === "sent" ? invite : undefined });
    return delivery;
  };
  const saveSchedule = (household: HeldHousehold, recurrence: MeetingRecurrence): MeetingScheduleSaved => {
    const invites = keepSchedule(household, recurrence);
    return {
      schedule: toMeetingScheduleView(recurrence, household.timeZone, now()),
      invites,
      sentTo: invites === "sent" ? household.members.flatMap(({ id, email }) => (email ? [id] : [])) : [],
    };
  };

  const agendaMeetingFor = (caller: Caller, phoneId: PhoneId): AgendaMeeting => {
    const { household } = caller;
    const inProgress = meetingInProgressOf(household);
    if (inProgress) {
      const { id: meetingId, startedAt, consent } = inProgress;
      return { kind: "in-progress", meetingId, startedAt, consented: consent !== null, heldOn: holderOf(caller, inProgress, phoneId) };
    }
    const { recurrence, timeZone } = household;
    const next = recurrence && nextMeeting(recurrence, timeZone, now());
    if (!recurrence || !next) return { kind: "unscheduled" };
    return { kind: "scheduled", startsAt: next.startsAt, timeZone };
  };

  const addToInbox = (household: HeldHousehold, newTopic: Omit<TopicView, "id">): TopicView => {
    const { private: isPrivate, ...rest } = newTopic;
    const addedAt = now().toISOString();
    const topic: HeldTopic = { id: TopicId.parse(nextUuid()), ...rest, privateSince: isPrivate ? addedAt : null, addedAt };
    hold({ ...household, topics: [...household.topics, topic] });
    return toTopicView(topic);
  };

  const apiOn = (phoneId: PhoneId): LovekeepApi => ({
    signIn: async ({ provider, identityToken }) => {
      if (cannotReach("signIn")) return err("unreachable");
      if (identityTokens.get(identityToken) !== provider) return err("invalid-identity-token");
      const sessionToken = `session-token-${nextUuid()}`;
      sessions.set(sessionToken, identityToken);
      return ok({ sessionToken });
    },

    getHousehold: async (sessionToken) => {
      const found = householdOf("getHousehold", sessionToken);
      return found.ok ? ok(toHouseholdView(found.value.household, found.value.identity)) : found;
    },

    setUpHousehold: async (sessionToken, setup) => {
      const signedIn = signedInAs("setUpHousehold", sessionToken);
      if (!signedIn.ok) return signedIn;
      const identity = signedIn.value;
      if (householdLinkedTo(identity)) return err("household-already-set-up");
      const household: HeldHousehold = {
        id: HouseholdId.parse(nextUuid()),
        language: setup.language,
        timeZone: setup.timeZone,
        members: [
          {
            id: MemberId.parse(nextUuid()),
            name: setup.yourName,
            ...(setup.yourEmail ? { email: setup.yourEmail } : {}),
            loveLanguages: [],
            identity,
          },
          ...setup.otherMembers.map(({ name, email }) => ({
            id: MemberId.parse(nextUuid()),
            name,
            ...(email ? { email } : {}),
            loveLanguages: [],
          })),
        ],
        topics: [],
        importantDates: [],
        actionItemsAddedByHand: [],
        actionItemsDone: [],
        chosenOwners: new Map(),
        meetings: [],
        reveals: [],
      };
      hold(household);
      return ok(toHouseholdView(household, identity));
    },

    updateHousehold: async (sessionToken, changes) => {
      const found = householdOf("updateHousehold", sessionToken);
      if (!found.ok) return found;
      const { identity, household } = found.value;

      if (!limitHouseholdEdits(identity).ok) return err("unreachable");
      if (changesMemberOutsideHousehold(household, changes)) return err("member-not-in-household");
      if (changesAnotherLinkedMembersEmail(household, identity, changes)) return err("unreachable");
      const updated: HeldHousehold = {
        ...household,
        timeZone: changes.timeZone ?? household.timeZone,
        members: household.members.map((member) => withMemberChanges(member, changes)),
      };
      hold(updated);
      if (changes.timeZone !== undefined && updated.recurrence) keepSchedule(updated, updated.recurrence);
      return ok(toHouseholdView(updated, identity));
    },

    setLoveLanguages: async (sessionToken, memberId, loveLanguages) => {
      const signedIn = signedInAs("setLoveLanguages", sessionToken);
      if (!signedIn.ok) return signedIn;
      const allowed = limitHouseholdEdits(signedIn.value);
      if (!allowed.ok) return allowed;
      if (!LoveLanguages.safeParse(loveLanguages).success) return err("unreachable");
      const household = householdLinkedTo(signedIn.value);
      if (!household) return err("household-not-set-up");
      const target = toHouseholdView(household, signedIn.value).members.find(({ id }) => id === memberId);
      if (!target) return err("member-not-in-household");
      if (!maySetLoveLanguagesOf(target)) return err("love-languages-owned-by-member");
      if (householdChangesMeanwhile) {
        householdChangesMeanwhile = false;
        return err("household-changed");
      }
      const updated: HeldHousehold = {
        ...household,
        members: household.members.map((member) => (member.id === memberId ? { ...member, loveLanguages } : member)),
      };
      hold(updated);
      return ok(toHouseholdView(updated, signedIn.value));
    },

    leaveHousehold: async (sessionToken) => {
      const found = householdOf("leaveHousehold", sessionToken);
      if (!found.ok) return found;
      const { identity, household, you } = found.value;
      if (linkedIdentitiesOf(household).length === 1) return err("last-linked-member");
      hold({
        ...household,
        members: household.members.map((member) => (member.id === you ? { id: member.id, name: member.name, loveLanguages: [] } : member)),
        topics: household.topics.filter((topic) => topic.author !== you || isRevealed(topic, household)),
        householdInvite: undefined,
      });
      endAccessOf(identity);
      return ok(undefined);
    },

    deleteHousehold: async (sessionToken) => {
      const signedIn = signedInAs("deleteHousehold", sessionToken);
      if (!signedIn.ok) return signedIn;
      const household = householdLinkedTo(signedIn.value);
      if (household && linkedIdentitiesOf(household).length > 1) return err("other-member-linked");
      if (household) households.delete(household.id);
      endAccessOf(signedIn.value);
      return household ? ok(undefined) : err("household-not-set-up");
    },

    exportHousehold: async (sessionToken) => {
      const found = householdOf("exportHousehold", sessionToken);
      if (!found.ok) return found;
      const { identity, household, you } = found.value;
      const allowed = limitExports(identity);
      if (!allowed.ok) return allowed;
      return ok({
        exportedAt,
        household: {
          id: household.id,
          language: household.language,
          timeZone: household.timeZone,
          members: household.members.map(({ id, name, email, loveLanguages, identity: linkedTo }) => ({
            id,
            name,
            ...(email ? { email } : {}),
            loveLanguages,
            linked: linkedTo !== undefined,
          })),
        },
        sections: {
          topics: household.topics
            .filter(topicIsVisible({ ...household, reveals: [] }, you))
            .map((topic) => ({ ...toTopicView(topic), addedAt: topic.addedAt })),
          importantDates: household.importantDates.map((date) => ({ ...date, addedAt: exportedAt })),
          actionItems: {
            addedByHand: household.actionItemsAddedByHand.map((actionItem) => ({ ...actionItem, addedAt: exportedAt })),
            done: household.actionItemsDone.map((id) => ({ id, doneAt: exportedAt })),
            chosenOwners: [...household.chosenOwners].map(([id, memberId]) => ({ id, memberId })),
          },
          devices: devicesOf(identity).map(() => ({ registeredAt: exportedAt })),
        },
      });
    },

    createHouseholdInvite: async (sessionToken) => {
      const signedIn = signedInAs("createHouseholdInvite", sessionToken);
      if (!signedIn.ok) return signedIn;
      const inviter = signedIn.value;
      const allowed = limitInvites(inviter);
      if (!allowed.ok) return allowed;
      const household = householdLinkedTo(inviter);
      if (!household) return err("household-not-set-up");
      const unlinked = household.members.filter(({ identity }) => identity === undefined);
      if (unlinked.length === 0) return err("every-member-linked");
      if (unlinked.length > 1) return err("several-members-unlinked");
      const joinCode = joinCodeFrom(new Uint8Array(JOIN_CODE_LENGTH).fill(++joinCodesMade));
      const expiresAt = new Date(now().getTime() + HOUSEHOLD_INVITE_LIFETIME_MS);
      hold({ ...household, householdInvite: { joinCode, expiresAt } });
      return ok({ joinCode: formatJoinCode(joinCode), expiresAt: expiresAt.toISOString() });
    },

    getHouseholdInvite: async (sessionToken) => {
      const found = householdOf("getHouseholdInvite", sessionToken);
      if (!found.ok) return found;
      const invite = found.value.household.householdInvite;
      if (!invite || !isLive(invite)) return err("no-household-invite");
      const { expiresAt, waitingJoin } = invite;
      return ok({
        expiresAt: expiresAt.toISOString(),
        ...(waitingJoin && { waitingJoin: { id: waitingJoin.id, redeemedAt: waitingJoin.redeemedAt.toISOString() } }),
      });
    },

    cancelHouseholdInvite: async (sessionToken) => {
      const found = householdOf("cancelHouseholdInvite", sessionToken);
      if (!found.ok) return found;
      const { household } = found.value;
      if (!isInviting(household)) return err("no-household-invite");
      hold({ ...household, householdInvite: undefined });
      return ok(undefined);
    },

    confirmWaitingJoin: async (sessionToken, id) => {
      const answered = waitingJoinToAnswer("confirmWaitingJoin", sessionToken, id);
      if (!answered.ok) return answered;
      const { household, joiner } = answered.value;
      if (!isLive(household.householdInvite)) return err("no-waiting-join");
      if (householdLinkedTo(joiner)) {
        hold(withoutWaitingJoin(household));
        return err("no-waiting-join");
      }
      hold({
        ...household,
        members: household.members.map((member) => (member.identity ? member : { ...member, identity: joiner })),
        householdInvite: undefined,
      });
      return ok(undefined);
    },

    declineWaitingJoin: async (sessionToken, id) => {
      const answered = waitingJoinToAnswer("declineWaitingJoin", sessionToken, id);
      if (!answered.ok) return answered;
      hold({ ...answered.value.household, householdInvite: undefined });
      return ok(undefined);
    },

    redeemJoinCode: async (sessionToken, typedJoinCode) => {
      const signedIn = signedInAs("redeemJoinCode", sessionToken);
      if (!signedIn.ok) return signedIn;
      const joiner = signedIn.value;
      const allowed = limitRedeems(joiner);
      if (!allowed.ok) return allowed;
      const sent = JoinCodeToRedeem.safeParse({ joinCode: typedJoinCode });
      if (!sent.success) return err("unreachable");
      const read = readJoinCode(sent.data.joinCode);
      if (!read.ok) return read;
      const joinable = householdToJoin(joiner, read.value);
      if (!joinable.ok) return joinable;
      waitOn(joinable.value, joiner);
      return ok({ status: "waiting" });
    },

    getJoinProgress: async (sessionToken) => {
      const signedIn = signedInAs("getJoinProgress", sessionToken);
      if (!signedIn.ok) return signedIn;
      const household = householdLinkedTo(signedIn.value);
      if (household) return ok({ status: "has-household", household: toHouseholdView(household, signedIn.value) });
      return ok({ status: isWaiting(signedIn.value) ? "waiting" : "not-waiting" });
    },

    withdrawWaitingJoin: async (sessionToken) => {
      const signedIn = signedInAs("withdrawWaitingJoin", sessionToken);
      if (!signedIn.ok) return signedIn;
      const allowed = limitWithdrawals(signedIn.value);
      if (!allowed.ok) return allowed;
      const wasWaiting = isWaiting(signedIn.value);
      endWaitOf(signedIn.value);
      return wasWaiting ? ok(undefined) : err("no-waiting-join");
    },

    listTopics: async (sessionToken) => {
      const found = householdOf("listTopics", sessionToken);
      return found.ok ? ok({ topics: topicsVisibleTo(found.value).map(toTopicView) }) : found;
    },

    addTopic: async (sessionToken, newTopic) => {
      const signedIn = signedInAs("addTopic", sessionToken);
      if (!signedIn.ok) return signedIn;
      const parsed = NewTopic.safeParse(newTopic);
      if (!parsed.success) return err("unreachable");
      const caller = callerLinkedAs(signedIn.value);
      if (!caller.ok) return caller;
      const { household, you } = caller.value;
      const author = parsed.data.author ?? you;
      const refusal = addTopicRefusalOf(caller.value, parsed.data, author);
      if (refusal) return err(refusal);
      return ok(addToInbox(household, { ...parsed.data, author }));
    },

    updateTopic: async (sessionToken, id, changes) => {
      const signedIn = signedInAs("updateTopic", sessionToken);
      if (!signedIn.ok) return signedIn;
      const parsed = TopicChanges.safeParse(changes);
      if (!parsed.success) return err("unreachable");
      const caller = callerLinkedAs(signedIn.value);
      if (!caller.ok) return caller;
      const { household, you } = caller.value;
      const topic = topicsVisibleTo(caller.value).find((each) => each.id === id);
      if (!topic) return err("topic-not-found");
      if (switchesPrivacy(topic, parsed.data) && topic.author !== you) return err("not-topic-author");
      const edited = withChanges(topic, parsed.data, now());
      hold({ ...household, topics: household.topics.map((each) => (each.id === id ? edited : each)) });
      return ok(toTopicView(edited));
    },

    removeTopic: async (sessionToken, id) => {
      const found = householdOf("removeTopic", sessionToken);
      if (!found.ok) return found;
      if (!topicsVisibleTo(found.value).some((topic) => topic.id === id)) return err("topic-not-found");
      const { household } = found.value;
      hold({ ...household, topics: household.topics.filter((topic) => topic.id !== id) });
      return ok(undefined);
    },

    reorderTopics: async (sessionToken, order) => {
      const signedIn = signedInAs("reorderTopics", sessionToken);
      if (!signedIn.ok) return signedIn;
      const parsed = TopicOrder.safeParse({ order });
      if (!parsed.success) return err("unreachable");
      const caller = callerLinkedAs(signedIn.value);
      if (!caller.ok) return caller;
      const { household } = caller.value;
      const visible = topicsVisibleTo(caller.value);
      const reordered = parsed.data.order.flatMap((id) => visible.find((topic) => topic.id === id) ?? []);
      if (reordered.length !== visible.length || order.length !== visible.length) {
        return err("order-out-of-date");
      }
      const topics = household.topics.map((topic) =>
        visible.includes(topic) ? (reordered[visible.indexOf(topic)] ?? topic) : topic,
      );
      hold({ ...household, topics });
      return ok({ topics: reordered.map(toTopicView) });
    },

    getMeetingSchedule: async (sessionToken) => {
      const found = householdOf("getMeetingSchedule", sessionToken);
      if (!found.ok) return found;
      const { recurrence, timeZone } = found.value.household;
      return recurrence ? ok(toMeetingScheduleView(recurrence, timeZone, now())) : err("no-meeting-schedule");
    },

    setMeetingSchedule: async (sessionToken, setting) => {
      const found = householdOf("setMeetingSchedule", sessionToken);
      if (!found.ok) return found;
      const { household } = found.value;
      const recurrence = setRecurrence({
        existing: household.recurrence,
        setting,
        timeZone: household.timeZone,
        now: now(),
      });
      if (!recurrence.ok) return recurrence;
      return ok(saveSchedule(household, recurrence.value));
    },

    changeOccurrence: async (sessionToken, occurrence, change) => {
      const found = householdOf("changeOccurrence", sessionToken);
      if (!found.ok) return found;
      const { household } = found.value;
      if (!household.recurrence) return err("no-meeting-schedule");
      const changed = changeOccurrence(household.recurrence, household.timeZone, occurrence, change, now());
      if (!changed.ok) return changed;
      return ok(saveSchedule(household, changed.value));
    },

    startMeeting: async (sessionToken) => {
      const found = householdOf("startMeeting", sessionToken);
      if (!found.ok) return found;
      const { household, you } = found.value;
      const inProgress = meetingInProgressOf(household);
      const elsewhere = inProgress && otherPhoneRefusal(found.value, inProgress, phoneId);
      if (elsewhere) return err(elsewhere);
      if (inProgress) return ok(seenBy(found.value, inProgress, phoneId));
      if (meetingsCountedInADay(household) + 1 > MAX_MEETINGS_PER_DAY) return err("too-many-meetings-today");
      const meeting: MeetingView = {
        id: MeetingId.parse(nextUuid()),
        status: "in-progress",
        startedAt: now().toISOString(),
        consent: null,
        failureReason: null,
      };
      startedOn.set(meeting.id, { memberId: you, phoneId });
      hold({ ...household, meetings: [...household.meetings, meeting] });
      return ok(seenBy(found.value, meeting, phoneId));
    },

    recordConsent: async (sessionToken, meetingId) => {
      const found = householdOf("recordConsent", sessionToken);
      if (!found.ok) return found;
      const { household, you } = found.value;
      const meeting = meetingOf(household, meetingId);
      if (!meeting) return err("meeting-not-found");
      const elsewhere = otherPhoneRefusal(found.value, meeting, phoneId);
      if (elsewhere) return err(meetingIsInProgress(meeting) ? elsewhere : "meeting-not-in-progress");
      if (meeting.consent) return ok(seenBy(found.value, meeting, phoneId));
      if (!meetingIsInProgress(meeting)) return err("meeting-not-in-progress");
      const givenAt = now().toISOString();
      const consented: MeetingView = {
        ...meeting,
        consent: {
          givenAt,
          recordingMemberId: you,
          members: household.members.map(({ id, name }) => ({ id, name })),
        },
      };
      replaceMeeting(withReveal(household, { meetingId, memberId: you, givenAt }), consented);
      return ok(seenBy(found.value, consented, phoneId));
    },

    revealPrivateTopics: async (sessionToken, meetingId) => {
      const found = householdOf("revealPrivateTopics", sessionToken);
      if (!found.ok) return found;
      const { household, you } = found.value;
      const meeting = meetingOf(household, meetingId);
      if (!meeting) return err("meeting-not-found");
      if (!meetingIsInProgress(meeting)) return err("meeting-not-in-progress");
      hold(withReveal(household, { meetingId, memberId: you, givenAt: now().toISOString() }));
      return ok(undefined);
    },

    getMeeting: async (sessionToken, meetingId) => {
      const found = householdOf("getMeeting", sessionToken);
      if (!found.ok) return found;
      const meeting = meetingOf(found.value.household, meetingId);
      return meeting ? ok(seenBy(found.value, meeting, phoneId)) : err("meeting-not-found");
    },

    endMeeting: async (sessionToken, meetingId, end) => {
      const found = householdOf("endMeeting", sessionToken);
      if (!found.ok) return found;
      const { household } = found.value;
      const meeting = meetingOf(household, meetingId);
      if (!meeting) return err("meeting-not-found");
      if (meeting.status === "ended") return ok(meeting);
      if (!meetingIsInProgress(meeting)) return err("meeting-not-in-progress");
      const heldHere = holderOf(found.value, meeting, phoneId).kind === "this-phone";
      const slotIsUnused = heldHere && end?.unusedSlotNumber === slotNumberOf(meetingId);
      if (uploadSlotIsOpen(meeting) && !slotIsUnused) return err("recording-under-way");
      const ended: MeetingView = { ...meeting, status: "ended" };
      replaceMeeting(household, ended);
      return ok(ended);
    },

    discardRecording: async (sessionToken, meetingId, slotNumber) => {
      const found = recordingMeetingOf("discardRecording", sessionToken, meetingId, phoneId);
      if (!found.ok) return found;
      const { household, meeting } = found.value;
      if (recordingsDiscarded.has(meetingId)) return ok(meeting);
      if (!awaitsRecording(meeting)) return err("meeting-not-in-progress");
      if (slotNumber !== recordingNumberOf(meetingId)) return err("upload-slot-changed");
      recordingsDiscarded.add(meetingId);
      discardUpload(meetingId);
      const ended: MeetingView = { ...meeting, status: "ended" };
      replaceMeeting(household, ended);
      return ok(ended);
    },

    listPastMeetings: async (sessionToken, before) => {
      const found = householdOf("listPastMeetings", sessionToken);
      if (!found.ok) return found;
      const past = found.value.household.meetings
        .filter((meeting) => isRecordedStatus(meeting.status) && (before === undefined || meeting.startedAt < before))
        .toReversed();
      const page = past.slice(0, PAST_MEETINGS_PAGE_SIZE);
      const last = page.at(-1);
      return ok({ meetings: page, nextBefore: past.length > page.length && last ? last.startedAt : null });
    },

    getSummary: async (sessionToken, meetingId) => {
      const found = summaryOf("getSummary", sessionToken, meetingId);
      if (!found.ok) return found;
      const { summary, household } = found.value;
      return ok({ ...summary, actionItems: summary.actionItems.map(withChosenOwnerIn(household)) });
    },

    getTranscript: async (sessionToken, meetingId) => {
      const found = summaryOf("getTranscript", sessionToken, meetingId);
      return found.ok ? ok(found.value.transcript) : found;
    },

    requestUploadSlot: async (sessionToken, meetingId, request) => {
      const found = recordingMeetingOf("requestUploadSlot", sessionToken, meetingId, phoneId);
      if (!found.ok) return found;
      const { household, meeting } = found.value;
      if (recordingsDiscarded.has(meetingId)) return err("recording-discarded");
      if (!awaitsRecording(meeting)) return err("meeting-not-in-progress");
      if (request?.after !== undefined && request.after !== slotNumberOf(meetingId)) return err("upload-slot-changed");
      if (meetingsCountedInADay(household, meeting.startedAt) > MAX_MEETINGS_PER_DAY) return err("too-many-meetings-today");
      if (lacksEntitlement(household, meetingId)) return err("no-entitlement");
      discardUpload(meetingId);
      return ok(issueUploadSlot(meetingId, request?.recording));
    },

    confirmUpload: async (sessionToken, meetingId) => {
      const found = recordingMeetingOf("confirmUpload", sessionToken, meetingId, phoneId);
      if (!found.ok) return found;
      const { household, meeting } = found.value;
      if (recordingsDiscarded.has(meetingId)) return err("recording-discarded");
      if (!awaitsRecording(meeting)) return ok(meeting);
      if (lacksEntitlement(household, meetingId)) return refuseAndDiscardUpload(meetingId, "no-entitlement");
      const sizeBytes = audioByMeeting.get(meetingId);
      if (!sizeBytes) return err("audio-not-uploaded");
      if (sizeBytes > MAX_AUDIO_BYTES) return refuseAndDiscardUpload(meetingId, "audio-too-large");
      const uploaded: MeetingView = { ...meeting, status: "uploaded" };
      replaceMeeting(household, uploaded);
      return ok(uploaded);
    },

    retryProcessing: async (sessionToken, meetingId) => {
      const found = householdOf("retryProcessing", sessionToken);
      if (!found.ok) return found;
      const { household } = found.value;
      const meeting = meetingOf(household, meetingId);
      if (!meeting) return err("meeting-not-found");
      if (stillProcessing(meeting)) return ok(meeting);
      const refusal = retryRefusalOf(meeting, processingAttemptsByMeeting.get(meetingId) ?? 0);
      if (refusal) return err(refusal);
      if (lacksEntitlement(household, meetingId)) return err("no-entitlement");
      const retried: MeetingView = { ...meeting, status: "uploaded", failureReason: null };
      replaceMeeting(household, retried);
      return ok(retried);
    },

    getAgenda: async (sessionToken) => {
      const found = householdOf("getAgenda", sessionToken);
      if (!found.ok) return found;
      const { household } = found.value;
      return ok({
        meeting: agendaMeetingFor(found.value, phoneId),
        sections: [
          { kind: "new-topics", topics: topicsRevealedToAll(household).map(toTopicView) },
          { kind: "important-dates", importantDates: upcomingImportantDates(household.importantDates, todayFor(household, now())) },
        ],
      });
    },

    listActionItems: async (sessionToken) => {
      const found = householdOf("listActionItems", sessionToken);
      return found.ok ? ok({ actionItems: actionItemsOf(found.value.household).filter(isOpenIn(found.value.household)) }) : found;
    },

    addActionItem: async (sessionToken, actionItem) => {
      const found = householdOf("addActionItem", sessionToken);
      if (!found.ok) return found;
      const { household } = found.value;
      if (!isMemberOf(household, actionItem.owner)) return err("member-not-in-household");
      const held = household.actionItemsAddedByHand;
      if (
        held.filter(isOpenIn(household)).length >= MAX_OPEN_ACTION_ITEMS_ADDED_BY_HAND ||
        held.length >= MAX_STORED_ACTION_ITEMS_ADDED_BY_HAND
      ) {
        return err("too-many-action-items-added-by-hand");
      }
      const added = actionItemViewOf(ActionItemId.parse(nextUuid()), actionItem);
      hold({ ...household, actionItemsAddedByHand: [...held, added] });
      return ok(listedByHand(added));
    },

    updateActionItem: async (sessionToken, id, replacement) => {
      const held = addedByHandHeld("updateActionItem", sessionToken, id);
      if (!held.ok) return held;
      const { household } = held.value;
      if (!isMemberOf(household, replacement.owner)) return err("member-not-in-household");
      const replaced = actionItemViewOf(id, replacement);
      hold({
        ...household,
        actionItemsAddedByHand: household.actionItemsAddedByHand.map((each) => (each.id === id ? replaced : each)),
      });
      return ok(listedByHand(replaced));
    },

    removeActionItem: async (sessionToken, id) => {
      const held = addedByHandHeld("removeActionItem", sessionToken, id);
      if (!held.ok) return held;
      const { household } = held.value;
      hold({
        ...household,
        actionItemsAddedByHand: household.actionItemsAddedByHand.filter((each) => each.id !== id),
        actionItemsDone: household.actionItemsDone.filter((doneId) => doneId !== id),
      });
      return ok(undefined);
    },

    chooseActionItemOwner: async (sessionToken, id, owner) => {
      const found = householdOf("chooseActionItemOwner", sessionToken);
      if (!found.ok) return found;
      const { household } = found.value;
      const listed = actionItemsOf(household).find((each) => each.id === id);
      if (!listed) return err("action-item-not-found");
      if (listed.addedByHand) return err("action-item-added-by-hand");
      if (!isMemberOf(household, owner)) return err("member-not-in-household");
      hold({ ...household, chosenOwners: new Map([...household.chosenOwners, [id, owner]]) });
      return ok(undefined);
    },

    markActionItemDone: async (sessionToken, id) => {
      const held = actionItemHeld("markActionItemDone", sessionToken, id);
      if (!held.ok) return held;
      const household = held.value;
      if (isOpenIn(household)({ id })) hold({ ...household, actionItemsDone: [...household.actionItemsDone, id] });
      return ok(undefined);
    },

    reopenActionItem: async (sessionToken, id) => {
      const held = actionItemHeld("reopenActionItem", sessionToken, id);
      if (!held.ok) return held;
      const household = held.value;
      hold({ ...household, actionItemsDone: household.actionItemsDone.filter((doneId) => doneId !== id) });
      return ok(undefined);
    },

    listImportantDates: async (sessionToken) => {
      const found = householdOf("listImportantDates", sessionToken);
      return found.ok ? ok({ importantDates: found.value.household.importantDates }) : found;
    },

    addImportantDate: async (sessionToken, importantDate) => {
      const found = householdOf("addImportantDate", sessionToken);
      if (!found.ok) return found;
      const { household } = found.value;
      const dates = household.importantDates;
      if (dates.length >= MAX_IMPORTANT_DATES) return err("too-many-important-dates");
      const added: ImportantDateView = { ...importantDate, id: ImportantDateId.parse(nextUuid()) };
      hold({ ...household, importantDates: [...dates, added] });
      return ok(added);
    },

    updateImportantDate: async (sessionToken, id, replacement) => {
      const found = householdOf("updateImportantDate", sessionToken);
      if (!found.ok) return found;
      const { household } = found.value;
      const dates = household.importantDates;
      if (!dates.some((date) => date.id === id)) return err("important-date-not-found");
      const replaced: ImportantDateView = { ...replacement, id };
      hold({ ...household, importantDates: dates.map((date) => (date.id === id ? replaced : date)) });
      return ok(replaced);
    },

    removeImportantDate: async (sessionToken, id) => {
      const found = householdOf("removeImportantDate", sessionToken);
      if (!found.ok) return found;
      const { household } = found.value;
      const dates = household.importantDates;
      if (!dates.some((date) => date.id === id)) return err("important-date-not-found");
      hold({ ...household, importantDates: dates.filter((date) => date.id !== id) });
      return ok(undefined);
    },

    registerDeviceToken: async (sessionToken, token) => {
      const found = householdOf("registerDeviceToken", sessionToken);
      if (!found.ok) return found;
      for (const [identity, held] of devicesByIdentityToken) {
        devicesByIdentityToken.set(identity, held.filter((each) => each !== token));
      }
      const others = devicesOf(found.value.identity).filter((held) => held !== token);
      devicesByIdentityToken.set(found.value.identity, [token, ...others].slice(0, MAX_DEVICE_TOKENS_PER_MEMBER));
      return ok(undefined);
    },

    unregisterDeviceToken: async (sessionToken, token) => {
      const found = householdOf("unregisterDeviceToken", sessionToken);
      if (!found.ok) return found;
      devicesByIdentityToken.set(
        found.value.identity,
        devicesOf(found.value.identity).filter((held) => held !== token),
      );
      return ok(undefined);
    },
  });

  const meetingHeldBy = (identityToken: IdentityToken, meetingId: MeetingId) => {
    const household = householdLinkedTo(identityToken);
    const meeting = household && meetingOf(household, meetingId);
    if (!meeting) throw new Error("The Household doesn't hold this Meeting");
    return { household, meeting };
  };

  type Hold = { readonly released: Promise<void>; readonly onlyNext: boolean };
  const held = new Map<keyof LovekeepApi, Hold>();
  const holdCalls = (call: keyof LovekeepApi, onlyNext: boolean) => {
    let release = () => {};
    held.set(call, { onlyNext, released: new Promise<void>((released) => (release = released)) });
    return () => release();
  };
  const onPhone = (phoneId: PhoneId) =>
    Object.fromEntries(
      Object.entries(apiOn(phoneId)).map(([name, call]) => [
        name,
        async (...args: unknown[]) => {
          const hold = held.get(name as keyof LovekeepApi);
          if (hold?.onlyNext) held.delete(name as keyof LovekeepApi);
          await hold?.released;
          return (call as (...callArgs: unknown[]) => unknown)(...args);
        },
      ]),
    ) as LovekeepApi;

  return {
    ...onPhone(A_PHONE),
    onPhone,
    holdReplies: (call: keyof LovekeepApi) => {
      const release = holdCalls(call, false);
      return () => {
        held.delete(call);
        release();
      };
    },
    holdNextRequest: (call: keyof LovekeepApi) => holdCalls(call, true),
    devicesOf,
    endSession: (sessionToken: SessionToken) => {
      sessions.delete(sessionToken);
    },
    storeTopic: (sessionToken: SessionToken, stored: { readonly text: string; readonly private: boolean }) => {
      const identity = sessions.get(sessionToken);
      const caller = identity ? callerLinkedAs(identity) : err("signed-out");
      if (!caller.ok) throw new Error(caller.error);
      return addToInbox(caller.value.household, { ...stored, author: caller.value.you });
    },
    meetingInProgress: (identityToken: IdentityToken) => {
      const household = householdLinkedTo(identityToken);
      return household && meetingInProgressOf(household);
    },
    receiveUpload: (slot: Pick<UploadSlotView, "url">, sizeBytes: number): "stored" | "refused" => {
      const issued = slotsIssued.get(slot.url);
      if (!issued || issued.expiresAt <= now() || !someHouseholdHolds(issued.meetingId)) return "refused";
      if (!issued.closed) audioByMeeting.set(issued.meetingId, sizeBytes);
      return "stored";
    },
    uploadMeeting: (identityToken: IdentityToken, meetingId: MeetingId) => {
      const { household, meeting } = meetingHeldBy(identityToken, meetingId);
      replaceMeeting(household, { ...meeting, status: "uploaded" });
    },
    summarizeMeeting: (
      identityToken: IdentityToken,
      meetingId: MeetingId,
      made: Omit<SummaryView, "meetingId" | "startedAt"> & { readonly transcript: Transcript },
    ) => {
      const { household, meeting } = meetingHeldBy(identityToken, meetingId);
      const { transcript, ...items } = made;
      summariesByMeeting.set(meetingId, { summary: { meetingId, startedAt: meeting.startedAt, ...items }, transcript });
      replaceMeeting(household, { ...meeting, status: "summarized" });
    },
    failMeeting: (identityToken: IdentityToken, meetingId: MeetingId, failureReason: ProcessingFailureReason) => {
      const { household, meeting } = meetingHeldBy(identityToken, meetingId);
      processingAttemptsByMeeting.set(meetingId, (processingAttemptsByMeeting.get(meetingId) ?? 0) + 1);
      replaceMeeting(household, { ...meeting, status: "failed", failureReason });
    },
    holdPastMeeting: (identityToken: IdentityToken, startedAt: Date) => {
      const household = householdLinkedTo(identityToken);
      if (!household) throw new Error("Only a Household can hold a Meeting");
      const meeting: MeetingView = {
        id: MeetingId.parse(nextUuid()),
        status: "uploaded",
        startedAt: startedAt.toISOString(),
        consent: null,
        failureReason: null,
      };
      hold({ ...household, meetings: [...household.meetings, meeting] });
    },
    registerIdentityToken: (identityToken: IdentityToken, provider: IdentityProvider) => {
      identityTokens.set(identityToken, provider);
    },
    reportInvitesAs: (delivery: "not-sent" | "over-budget" | undefined) => {
      troubledDelivery = delivery;
    },
    changeHouseholdDuringNextLoveLanguages: () => {
      householdChangesMeanwhile = true;
    },
    setSubscribed: (identityToken: IdentityToken, subscribed: boolean) => {
      const household = householdLinkedTo(identityToken);
      if (!household) throw new Error("Only a Household can subscribe");
      if (subscribed) withoutSubscription.delete(household.id);
      else withoutSubscription.add(household.id);
    },
    setUnreachable: (value: boolean | ReadonlySet<keyof LovekeepApi>) => {
      unreachable = value;
    },
  };
};

export type FakeLovekeepApi = ReturnType<typeof makeFakeLovekeepApi>;
