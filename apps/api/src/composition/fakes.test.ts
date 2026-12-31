import {
  DEV_IDENTITY_TOKENS,
  HouseholdExport,
  HouseholdInviteView,
  HouseholdView,
  JoinProgress,
  MeetingView,
  NewHouseholdInvite,
  TopicInbox,
  UploadSlotView,
  type IdentityProvider,
} from "@lovekeep/shared";
import { describe, expect, it } from "vitest";
import { buildServer } from "../http/server";
import { summaryReadyNotification, summaryReadyReminderKey } from "../processing/core";
import { composeWithFakes } from "./fakes";
import { sampleAnalysis, sampleTranscript } from "./sample-meeting";

const origin = "http://192.0.2.10:3000";
const alexAndSam = { yourName: "Alex", otherMembers: [{ name: "Sam" }], language: "en", timeZone: "America/New_York" };

const pathOf = (url: string) => {
  const parsed = new URL(url);
  return `${parsed.pathname}${parsed.search}`;
};

type Headers = { readonly authorization: string };

const fakesServer = () => {
  const composition = composeWithFakes({ audioSlotOrigin: () => origin });
  const server = buildServer(composition, { callerAddressSource: { kind: "socket" }, extraRoutes: composition.extraRoutes });
  const signIn = async (provider: IdentityProvider) => {
    const signedIn = await server.inject({
      method: "POST",
      url: "/sessions",
      payload: { provider, identityToken: DEV_IDENTITY_TOKENS[provider] },
    });
    return { authorization: `Bearer ${signedIn.json().sessionToken}` };
  };
  return { server, signIn };
};

const setUpOnFakes = async () => {
  const { server, signIn } = fakesServer();
  const headers = await signIn("apple");
  await server.inject({ method: "POST", url: "/household", headers, payload: alexAndSam });
  return { server, signIn, headers };
};

const waitOnFakes = async (server: ReturnType<typeof buildServer>, inviter: Headers, joiner: Headers) => {
  const { joinCode } = NewHouseholdInvite.parse(
    (await server.inject({ method: "POST", url: "/household/invite", headers: inviter })).json(),
  );
  await server.inject({ method: "POST", url: "/waiting-join", headers: joiner, payload: { joinCode } });
};

const waitingJoinOnFakes = async (server: ReturnType<typeof buildServer>, inviter: Headers) =>
  HouseholdInviteView.parse((await server.inject({ method: "GET", url: "/household/invite", headers: inviter })).json()).waitingJoin;

const joinOnFakes = async (server: ReturnType<typeof buildServer>, inviter: Headers, joiner: Headers) => {
  await waitOnFakes(server, inviter, joiner);
  const waitingJoin = await waitingJoinOnFakes(server, inviter);
  await server.inject({ method: "POST", url: `/household/invite/waiting-join/${waitingJoin?.id}/confirm`, headers: inviter });
};

const uploadedMeetingOnFakes = async () => {
  const { server, headers } = await setUpOnFakes();
  const meeting = MeetingView.parse((await server.inject({ method: "POST", url: "/meetings", headers })).json());
  await server.inject({ method: "PUT", url: `/meetings/${meeting.id}/consent`, headers });
  const slot = UploadSlotView.parse(
    (await server.inject({ method: "POST", url: `/meetings/${meeting.id}/upload-slot`, headers })).json(),
  );
  await server.inject({ method: "PUT", url: pathOf(slot.url), headers: slot.headers, payload: Buffer.from([1, 2, 3]) });
  await server.inject({ method: "PUT", url: `/meetings/${meeting.id}/upload`, headers });
  const exported = async () =>
    HouseholdExport.parse((await server.inject({ method: "GET", url: "/household/export", headers })).json());
  return { server, headers, meeting, exported };
};

describe("processing on the all-fakes server", () => {
  it("summarizes a Meeting once its upload is confirmed", async () => {
    const { server, headers, meeting } = await uploadedMeetingOnFakes();

    const shown = await server.inject({ method: "GET", url: `/meetings/${meeting.id}`, headers });

    expect(MeetingView.parse(shown.json()).status).toBe("summarized");
  });

  it("exports the Meeting's Transcript and Summary items", async () => {
    const { meeting, exported } = await uploadedMeetingOnFakes();

    expect((await exported()).sections.summaries).toEqual([
      {
        meetingId: meeting.id,
        summarizedAt: expect.any(String),
        transcript: sampleTranscript,
        decisions: sampleAnalysis.decisions.map((decision) => ({ id: expect.any(String), ...decision })),
        actionItems: sampleAnalysis.actionItems.map((item) => ({ id: expect.any(String), ...item })),
        memories: sampleAnalysis.memories.map((memory) => ({ id: expect.any(String), ...memory })),
      },
    ]);
  });

  it("holds the summary-ready push for both Members", async () => {
    const { meeting, exported } = await uploadedMeetingOnFakes();
    const { reminders } = (await exported()).sections;
    expect(reminders).toEqual([
      expect.objectContaining({
        key: summaryReadyReminderKey(meeting.id),
        memberIds: [expect.any(String), expect.any(String)],
        title: summaryReadyNotification("en", meeting.id).title,
        body: summaryReadyNotification("en", meeting.id).body,
      }),
    ]);
    expect(reminders).toEqual([expect.not.objectContaining({ opens: expect.anything() })]);
  });
});

describe("Household invites on the all-fakes server", () => {
  it("gives out join codes that differ from one server to the next, so nobody can predict them", async () => {
    const codeOfANewServer = async () => {
      const { server, headers } = await setUpOnFakes();
      const created = await server.inject({ method: "POST", url: "/household/invite", headers });
      return NewHouseholdInvite.parse(created.json()).joinCode;
    };

    expect(await codeOfANewServer()).not.toBe(await codeOfANewServer());
  });

  it("lets a second phone into the first one's Household once the inviter confirms", async () => {
    const { server, signIn, headers: alex } = await setUpOnFakes();
    const sam = await signIn("google");
    await joinOnFakes(server, alex, sam);

    const progress = JoinProgress.parse((await server.inject({ method: "GET", url: "/waiting-join", headers: sam })).json());
    expect(progress).toMatchObject({
      status: "has-household",
      household: { members: [{ name: "Alex", you: false }, { name: "Sam", linked: true, you: true }] },
    });
    await server.inject({ method: "POST", url: "/topics", headers: alex, payload: { text: "Plan a weekend away", private: false } });
    const samsInbox = TopicInbox.parse((await server.inject({ method: "GET", url: "/topics", headers: sam })).json());
    expect(samsInbox.topics).toMatchObject([{ text: "Plan a weekend away" }]);
  });

  it("shows the second phone the Love languages the first one set", async () => {
    const { server, signIn, headers: alex } = await setUpOnFakes();
    const sam = await signIn("google");
    await joinOnFakes(server, alex, sam);
    const { members } = HouseholdView.parse((await server.inject({ method: "GET", url: "/household", headers: alex })).json());

    await server.inject({
      method: "PUT",
      url: `/household/members/${members[0]?.id}/love-languages`,
      headers: alex,
      payload: { loveLanguages: ["quality-time", "acts-of-service"] },
    });

    const samSees = HouseholdView.parse((await server.inject({ method: "GET", url: "/household", headers: sam })).json());
    expect(samSees.members).toMatchObject([{ name: "Alex", loveLanguages: ["quality-time", "acts-of-service"] }, { name: "Sam", loveLanguages: [] }]);
  });

  it("lets the second person leave, which signs them out and leaves the first one's Household in place", async () => {
    const { server, signIn, headers: alex } = await setUpOnFakes();
    const sam = await signIn("google");
    await joinOnFakes(server, alex, sam);
    await server.inject({ method: "POST", url: "/topics", headers: sam, payload: { text: "Feeling stretched", private: true } });
    const phone = { token: "ExponentPushToken[sams-phone]" };
    expect((await server.inject({ method: "POST", url: "/device-tokens", headers: sam, payload: phone })).statusCode).toBe(204);

    expect((await server.inject({ method: "POST", url: "/household/leave", headers: sam })).statusCode).toBe(204);

    expect((await server.inject({ method: "GET", url: "/household", headers: sam })).statusCode).toBe(401);
    const samAgain = await signIn("google");
    await joinOnFakes(server, alex, samAgain);
    expect((await server.inject({ method: "GET", url: "/topics", headers: samAgain })).json()).toEqual({ topics: [] });
    const exported = (await server.inject({ method: "GET", url: "/household/export", headers: samAgain })).json();
    expect(exported).toMatchObject({ sections: { devices: [] } });
  });

  it("withdraws the second person's waiting join when they delete their account", async () => {
    const { server, signIn, headers: alex } = await setUpOnFakes();
    const sam = await signIn("google");
    await waitOnFakes(server, alex, sam);
    expect(await waitingJoinOnFakes(server, alex)).toBeDefined();

    expect((await server.inject({ method: "DELETE", url: "/household", headers: sam })).json()).toEqual({ error: "household-not-set-up" });

    expect(await waitingJoinOnFakes(server, alex)).toBeUndefined();
    expect((await server.inject({ method: "GET", url: "/waiting-join", headers: sam })).statusCode).toBe(401);
  });
});
