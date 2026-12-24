import { DEV_IDENTITY_TOKENS, HouseholdExport, MeetingView, NewHouseholdInvite, UploadSlotView, type IdentityProvider } from "@kin/shared";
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

const fakesServer = () => {
  const composition = composeWithFakes({ audioSlotOrigin: origin });
  const server = buildServer(composition, { extraRoutes: composition.extraRoutes });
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
});
