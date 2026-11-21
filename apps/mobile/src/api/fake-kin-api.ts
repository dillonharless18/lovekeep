import {
  changeOccurrence,
  EXPORTS_PER_MINUTE,
  HouseholdId,
  err,
  MAX_OPEN_TOPICS,
  MeetingId,
  MemberId,
  ok,
  setRecurrence,
  toMeetingScheduleView,
  TopicId,
  type HouseholdView,
  type IdentityProvider,
  type InviteDelivery,
  type MeetingRecurrence,
  type MeetingScheduleSaved,
  type MeetingView,
  type MemberView,
  type TopicView,
  type Result,
} from "@kin/shared";
import type { RequestFailure } from "../session/core";
import type { KinApi } from "./ports";

// An in-memory stand-in for the Kin API, following the same rules: only
// identity tokens registered for the provider they're sent as sign in, and
// each session sees only its own Household.
export const makeFakeKinApi = (options: { readonly now?: () => Date } = {}) => {
  const now = options.now ?? (() => new Date("2026-11-01T09:30:00.000Z"));
  const schedulesByIdentityToken = new Map<string, MeetingRecurrence>();
  const invitesHeldByIdentityToken = new Map<string, string>();
  const meetingsInProgressByIdentityToken = new Map<string, MeetingView>();
  const identityTokens = new Map<string, IdentityProvider>();
  const sessions = new Map<string, string>(); // session token → identity token
  const households = new Map<string, HouseholdView>(); // identity token → Household
  // true makes every call fail as unreachable; a set makes only those calls fail.
  let unreachable: boolean | ReadonlySet<keyof KinApi> = false;
  const cannotReach = (call: keyof KinApi) =>
    unreachable === true || (unreachable !== false && unreachable.has(call));
  // The time every export is stamped with.
  const exportedAt = "2026-11-01T09:30:00.000Z";
  const exportsBy = new Map<string, number>(); // identity token → exports
  const topicsBy = new Map<string, readonly TopicView[]>();
  let issued = 0;
  const nextUuid = () =>
    `00000000-0000-4000-8000-${String(++issued).padStart(12, "0")}`;

  const inboxFor = (sessionToken: string) => {
    const identity = sessions.get(sessionToken);
    if (!identity) return err("signed-out");
    const you = households.get(identity)?.members.find((member) => member.you);
    if (!you) return err("household-not-set-up");
    return ok({ identity, you: you.id, topics: topicsBy.get(identity) ?? [] });
  };

  const signedInAs = (
    call: keyof KinApi,
    sessionToken: string,
  ): Result<string, RequestFailure> => {
    if (cannotReach(call)) return err("unreachable");
    const identity = sessions.get(sessionToken);
    return identity ? ok(identity) : err("signed-out");
  };

  const householdOf = (
    call: keyof KinApi,
    sessionToken: string,
  ): Result<
    { readonly identity: string; readonly household: HouseholdView },
    RequestFailure | "household-not-set-up"
  > => {
    const identity = signedInAs(call, sessionToken);
    if (!identity.ok) return identity;
    const household = households.get(identity.value);
    return household ? ok({ identity: identity.value, household }) : err("household-not-set-up");
  };

  let troubledDelivery: "not-sent" | "over-budget" | undefined;
  const deliveryOf = (identity: string, household: HouseholdView, recurrence: MeetingRecurrence): InviteDelivery => {
    const recipients = household.members.flatMap(({ name, email }) =>
      email ? [{ address: email.toLowerCase(), name }] : [],
    );
    const invite = JSON.stringify({ recurrence, recipients });
    if (invitesHeldByIdentityToken.get(identity) === invite) return "unchanged";
    const delivery = recipients.length === 0 ? "no-recipients" : (troubledDelivery ?? "sent");
    if (delivery === "sent") invitesHeldByIdentityToken.set(identity, invite);
    else invitesHeldByIdentityToken.delete(identity);
    return delivery;
  };
  const saved = (
    identity: string,
    household: HouseholdView,
    recurrence: MeetingRecurrence,
  ): MeetingScheduleSaved => ({
    schedule: toMeetingScheduleView(recurrence, now()),
    invites: deliveryOf(identity, household, recurrence),
  });

  const api: KinApi = {
    signIn: async ({ provider, identityToken }) => {
      if (cannotReach("signIn")) return err("unreachable");
      if (identityTokens.get(identityToken) !== provider) return err("invalid-identity-token");
      const sessionToken = `session-token-${nextUuid()}`;
      sessions.set(sessionToken, identityToken);
      return ok({ sessionToken });
    },

    getHousehold: async (sessionToken) => {
      const found = householdOf("getHousehold", sessionToken);
      return found.ok ? ok(found.value.household) : found;
    },

    setUpHousehold: async (sessionToken, setup) => {
      const signedIn = signedInAs("setUpHousehold", sessionToken);
      if (!signedIn.ok) return signedIn;
      const identity = signedIn.value;
      if (households.has(identity)) return err("household-already-set-up");
      const household: HouseholdView = {
        id: HouseholdId.parse(nextUuid()),
        language: setup.language,
        members: [
          {
            id: MemberId.parse(nextUuid()),
            name: setup.yourName,
            ...(setup.yourEmail ? { email: setup.yourEmail } : {}),
            linked: true,
            you: true,
          },
          ...setup.otherMembers.map(({ name, email }) => ({
            id: MemberId.parse(nextUuid()),
            name,
            ...(email ? { email } : {}),
            linked: false,
            you: false,
          })),
        ],
      };
      households.set(identity, household);
      return ok(household);
    },

    updateHousehold: async (sessionToken, changes) => {
      const found = householdOf("updateHousehold", sessionToken);
      if (!found.ok) return found;
      const { identity, household } = found.value;

      const memberIds = new Set(household.members.map(({ id }) => id));
      if (changes.members.some(({ id }) => !memberIds.has(id))) {
        return err("member-not-in-household");
      }
      // The API's email-owned-by-member rule needs a second linked Member,
      // which v1 can't create, so the fake (like the HTTP adapter) leaves it
      // out until v2's partner invite.

      const edit = (member: MemberView): MemberView => {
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
      const updated: HouseholdView = { ...household, members: household.members.map(edit) };
      households.set(identity, updated);
      return ok(updated);
    },

    deleteHousehold: async (sessionToken) => {
      const signedIn = signedInAs("deleteHousehold", sessionToken);
      if (!signedIn.ok) return signedIn;
      const identity = signedIn.value;
      const deleted = households.delete(identity);
      topicsBy.delete(identity);
      schedulesByIdentityToken.delete(identity);
      invitesHeldByIdentityToken.delete(identity);
      meetingsInProgressByIdentityToken.delete(identity);
      // v1's fake Households have one linked Member, the caller, so ending
      // their sessions ends every Member's. Like the API, it ends them even
      // when there's no Household left, as after a deletion cut short.
      for (const [token, owner] of [...sessions]) {
        if (owner === identity) sessions.delete(token);
      }
      return deleted ? ok(undefined) : err("household-not-set-up");
    },

    exportHousehold: async (sessionToken) => {
      const found = householdOf("exportHousehold", sessionToken);
      if (!found.ok) return found;
      const { identity, household } = found.value;
      // Like the API's per-minute limit, without the minute: tests are short.
      const exported = (exportsBy.get(identity) ?? 0) + 1;
      exportsBy.set(identity, exported);
      if (exported > EXPORTS_PER_MINUTE) return err("rate-limited");
      return ok({
        exportedAt,
        household: {
          id: household.id,
          language: household.language,
          members: household.members.map(({ id, name, email, linked }) => ({
            id,
            name,
            ...(email ? { email } : {}),
            linked,
          })),
        },
        sections: {
          topics: (topicsBy.get(identity) ?? []).map((topic) => ({ ...topic, addedAt: exportedAt })),
        },
      });
    },

    listTopics: async (sessionToken) => {
      if (cannotReach("listTopics")) return err("unreachable");
      const inbox = inboxFor(sessionToken);
      return inbox.ok ? ok({ topics: inbox.value.topics }) : inbox;
    },

    addTopic: async (sessionToken, { text, private: isPrivate }) => {
      if (cannotReach("addTopic")) return err("unreachable");
      const inbox = inboxFor(sessionToken);
      if (!inbox.ok) return inbox;
      const { identity, you, topics } = inbox.value;
      if (topics.length >= MAX_OPEN_TOPICS) return err("topic-inbox-full");
      const topic: TopicView = { id: TopicId.parse(nextUuid()), text, private: isPrivate, author: you };
      topicsBy.set(identity, [...topics, topic]);
      return ok(topic);
    },

    updateTopic: async (sessionToken, id, changes) => {
      if (cannotReach("updateTopic")) return err("unreachable");
      const inbox = inboxFor(sessionToken);
      if (!inbox.ok) return inbox;
      const { identity, topics } = inbox.value;
      const topic = topics.find((each) => each.id === id);
      if (!topic) return err("topic-not-found");
      const edited = { ...topic, ...changes };
      topicsBy.set(identity, topics.map((each) => (each.id === id ? edited : each)));
      return ok(edited);
    },

    removeTopic: async (sessionToken, id) => {
      if (cannotReach("removeTopic")) return err("unreachable");
      const inbox = inboxFor(sessionToken);
      if (!inbox.ok) return inbox;
      const { identity, topics } = inbox.value;
      if (!topics.some((topic) => topic.id === id)) return err("topic-not-found");
      topicsBy.set(identity, topics.filter((topic) => topic.id !== id));
      return ok(undefined);
    },

    reorderTopics: async (sessionToken, order) => {
      if (cannotReach("reorderTopics")) return err("unreachable");
      const inbox = inboxFor(sessionToken);
      if (!inbox.ok) return inbox;
      const { identity, topics } = inbox.value;
      const reordered = order.flatMap((id) => topics.find((topic) => topic.id === id) ?? []);
      if (reordered.length !== topics.length || order.length !== topics.length) {
        return err("order-out-of-date");
      }
      topicsBy.set(identity, reordered);
      return ok({ topics: reordered });
    },

    getMeetingSchedule: async (sessionToken) => {
      const found = householdOf("getMeetingSchedule", sessionToken);
      if (!found.ok) return found;
      const recurrence = schedulesByIdentityToken.get(found.value.identity);
      return recurrence ? ok(toMeetingScheduleView(recurrence, now())) : err("no-meeting-schedule");
    },

    setMeetingSchedule: async (sessionToken, setting) => {
      const found = householdOf("setMeetingSchedule", sessionToken);
      if (!found.ok) return found;
      const { identity, household } = found.value;
      const recurrence = setRecurrence({ existing: schedulesByIdentityToken.get(identity), setting, now: now() });
      if (!recurrence.ok) return recurrence;
      schedulesByIdentityToken.set(identity, recurrence.value);
      return ok(saved(identity, household, recurrence.value));
    },

    changeOccurrence: async (sessionToken, occurrence, change) => {
      const found = householdOf("changeOccurrence", sessionToken);
      if (!found.ok) return found;
      const { identity, household } = found.value;
      const existing = schedulesByIdentityToken.get(identity);
      if (!existing) return err("no-meeting-schedule");
      const changed = changeOccurrence(existing, occurrence, change, now());
      if (!changed.ok) return changed;
      schedulesByIdentityToken.set(identity, changed.value);
      return ok(saved(identity, household, changed.value));
    },

    startMeeting: async (sessionToken) => {
      const found = householdOf("startMeeting", sessionToken);
      if (!found.ok) return found;
      const { identity } = found.value;
      const meeting = meetingsInProgressByIdentityToken.get(identity) ?? {
        id: MeetingId.parse(nextUuid()),
        status: "in-progress",
        startedAt: now().toISOString(),
      };
      meetingsInProgressByIdentityToken.set(identity, meeting);
      return ok(meeting);
    },
  };

  return {
    ...api,
    meetingInProgress: (identityToken: string) => meetingsInProgressByIdentityToken.get(identityToken),
    // In this fake an identity token stands for one person, so signing in
    // again with the same token is the same account signing in again.
    registerIdentityToken: (identityToken: string, provider: IdentityProvider) => {
      identityTokens.set(identityToken, provider);
    },
    reportInvitesAs: (delivery: "not-sent" | "over-budget" | undefined) => {
      troubledDelivery = delivery;
    },
    setUnreachable: (value: boolean | ReadonlySet<keyof KinApi>) => {
      unreachable = value;
    },
  };
};

export type FakeKinApi = ReturnType<typeof makeFakeKinApi>;
