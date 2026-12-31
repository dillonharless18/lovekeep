import { DEV_IDENTITY_TOKENS, MeetingView, UPLOAD_SLOT_LIFETIME_MS, UploadSlotView } from "@lovekeep/shared";
import { Readable } from "node:stream";
import { describe, expect, it } from "vitest";
import { composeWithFakes } from "../composition/fakes";
import { buildServer } from "./server";

const origin = "http://192.0.2.10:3000";

const signedInOnFakes = async () => {
  const composition = composeWithFakes({ audioSlotOrigin: () => origin });
  const server = buildServer(composition, { callerAddressSource: { kind: "socket" }, extraRoutes: composition.extraRoutes });
  const signedIn = await server.inject({
    method: "POST",
    url: "/sessions",
    payload: { provider: "apple", identityToken: DEV_IDENTITY_TOKENS.apple },
  });
  const headers = { authorization: `Bearer ${signedIn.json().sessionToken}` };
  await server.inject({
    method: "POST",
    url: "/household",
    headers,
    payload: { yourName: "Alex", otherMembers: [{ name: "Sam" }], language: "en", timeZone: "America/New_York" },
  });
  const meeting = MeetingView.parse((await server.inject({ method: "POST", url: "/meetings", headers })).json());
  await server.inject({ method: "PUT", url: `/meetings/${meeting.id}/consent`, headers });
  const slot = UploadSlotView.parse(
    (await server.inject({ method: "POST", url: `/meetings/${meeting.id}/upload-slot`, headers })).json(),
  );
  return { server, headers, meeting, slot };
};

const pathOf = (url: string) => {
  const parsed = new URL(url);
  return `${parsed.pathname}${parsed.search}`;
};

describe("the all-fakes server's audio uploads", () => {
  it("waits as long as an upload slot lasts for the audio to arrive", () => {
    const composition = composeWithFakes({ audioSlotOrigin: () => origin });

    const server = buildServer(composition, {
      callerAddressSource: { kind: "socket" },
      extraRoutes: composition.extraRoutes,
      requestTimeoutMs: composition.requestTimeoutMs,
    });

    expect(server.server.requestTimeout).toBe(UPLOAD_SLOT_LIFETIME_MS);
  });

  it("hands out slots on its own address, and takes the audio there so the upload can be confirmed", async () => {
    const { server, headers, meeting, slot } = await signedInOnFakes();

    const put = await server.inject({
      method: "PUT",
      url: pathOf(slot.url),
      headers: { ...slot.headers, "content-type": "audio/mp4" },
      payload: Buffer.from([1, 2, 3]),
    });
    const confirmed = await server.inject({ method: "PUT", url: `/meetings/${meeting.id}/upload`, headers });

    expect(new URL(slot.url).origin).toBe(origin);
    expect(put.statusCode).toBe(201);
    expect(MeetingView.parse(confirmed.json()).status).toBe("uploaded");
  });

  it("refuses an upload through a slot it never handed out, as Blob Storage does", async () => {
    const { server, slot } = await signedInOnFakes();

    const put = await server.inject({
      method: "PUT",
      url: pathOf(slot.url).replace(/slot=\d+/, "slot=999"),
      headers: slot.headers,
      payload: Buffer.from([1, 2, 3]),
    });

    expect(put.statusCode).toBe(403);
  });

  it("refuses a slot it never handed out before reading any of the body", async () => {
    const { server, slot } = await signedInOnFakes();
    const unreadable = new Readable({
      read() {
        this.destroy(new Error("The body was read"));
      },
    });

    const put = await server.inject({
      method: "PUT",
      url: pathOf(slot.url).replace(/slot=\d+/, "slot=999"),
      headers: { ...slot.headers, "content-type": "audio/mp4" },
      payload: unreadable,
    });

    expect(put.statusCode).toBe(403);
  });

  it("leaves the route out of a server not given the fake uploads", async () => {
    const { slot } = await signedInOnFakes();
    const server = buildServer(composeWithFakes({ audioSlotOrigin: () => origin }), { callerAddressSource: { kind: "socket" } });

    const put = await server.inject({ method: "PUT", url: pathOf(slot.url), payload: Buffer.from([1]) });

    expect(put.statusCode).toBe(404);
  });
});
