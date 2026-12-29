import { createHttpHeaders } from "@azure/core-rest-pipeline";
import type { HttpHeaders, HttpOperationResponse, IHttpClient, WebResource } from "@azure/storage-blob";
import { HouseholdId, MeetingId } from "@lovekeep/shared";
import { describe, expect, it } from "vitest";
import { makeFakeClock } from "../clock/fake-clock";
import { fifteenMinutesFrom } from "./audio-store.shared-suite";
import { makeBlobAudioStore } from "./blob-audio-store";

const key = "c3RvcmFnZS1rZXk=";
const clock = makeFakeClock(new Date("2026-11-20T17:00:00Z"));
const storeFor = (connectionString: string, emulator?: true) =>
  makeBlobAudioStore({ connectionString, containerPrefix: "meeting-audio", ...(emulator ? { emulator } : {}) }, clock);

describe("Blob audio store, before it talks to Blob Storage", () => {
  it.each([
    [
      "a repeated protocol, http first",
      `DefaultEndpointsProtocol=http;DefaultEndpointsProtocol=https;AccountName=lovekeepdev;AccountKey=${key};EndpointSuffix=core.windows.net`,
    ],
    [
      "a doubled blob endpoint, http first",
      `DefaultEndpointsProtocol=https;AccountName=lovekeepdev;AccountKey=${key};BlobEndpoint=http://lovekeepdev.blob.core.windows.net;BlobEndpoint=https://lovekeepdev.blob.core.windows.net`,
    ],
    ["the development storage shortcut", `UseDevelopmentStorage=true;AccountName=lovekeepdev;AccountKey=${key}`],
  ])("refuses %s, whose client would use http, unless told it's the emulator", (_, connectionString) => {
    expect(() => storeFor(connectionString)).toThrow(/https/);
    expect(() => storeFor(connectionString)).not.toThrow(new RegExp(key));
    expect(() => storeFor(connectionString, true)).not.toThrow();
  });

  it("refuses a blob endpoint with no protocol with its own error, without repeating the secret", () => {
    const read = () => storeFor(`BlobEndpoint=https://lovekeepdev.blob.core.windows.net;AccountName=lovekeepdev;AccountKey=${key}`);

    expect(read).toThrow("audio storage connection string");
    expect(read).not.toThrow(new RegExp(key));
  });

  it("accepts an https account", () => {
    expect(() =>
      storeFor(`DefaultEndpointsProtocol=https;AccountName=lovekeepdev;AccountKey=${key};EndpointSuffix=core.windows.net`),
    ).not.toThrow();
  });
});

const httpsAccount = `DefaultEndpointsProtocol=https;AccountName=lovekeepdev;AccountKey=${key};EndpointSuffix=core.windows.net`;
const lastModified = "Fri, 20 Nov 2026 16:00:00 GMT";

const containerXml = (name: string) =>
  `<Container><Name>${name}</Name><Properties><Last-Modified>${lastModified}</Last-Modified><Etag>"0x1"</Etag></Properties></Container>`;
const blobXml = (name: string, writtenAt = lastModified) =>
  `<Blob><Name>${name}</Name><Properties><Last-Modified>${writtenAt}</Last-Modified><Etag>"0x2"</Etag><Content-Length>3</Content-Length><BlobType>BlockBlob</BlobType></Properties></Blob>`;
const enumeration = (items: string) =>
  `<?xml version="1.0" encoding="utf-8"?><EnumerationResults ServiceEndpoint="https://lovekeepdev.blob.core.windows.net/">${items}<NextMarker /></EnumerationResults>`;

const headersOf = (values: Record<string, string>): HttpHeaders => {
  const headers = createHttpHeaders(values);
  const entries = () => [...headers];
  return {
    get: (name) => headers.get(name),
    set: (name, value) => headers.set(name, String(value)),
    contains: (name) => headers.has(name),
    remove: (name) => {
      const had = headers.has(name);
      headers.delete(name);
      return had;
    },
    rawHeaders: () => headers.toJSON(),
    headersArray: () => entries().map(([name, value]) => ({ name, value })),
    headerNames: () => entries().map(([name]) => name),
    headerValues: () => entries().map(([, value]) => value),
    clone: () => headersOf(headers.toJSON()),
    toJson: (options) => headers.toJSON(options),
  };
};

const makeStandInBlobService = (service: {
  readonly listed: readonly string[];
  readonly standing: Readonly<Record<string, readonly string[]>>;
  readonly blobsWrittenAt?: string;
}): IHttpClient => ({
  sendRequest: async (request: WebResource): Promise<HttpOperationResponse> => {
    const container = new URL(request.url).pathname.slice(1);
    const reply = (status: number, body: string, headers: Record<string, string> = {}): HttpOperationResponse => ({
      request,
      status,
      headers: headersOf({ "content-type": "application/xml", ...headers }),
      bodyAsText: body,
    });
    if (container === "") return reply(200, enumeration(`<Containers>${service.listed.map(containerXml).join("")}</Containers>`));
    const blobs = service.standing[container];
    if (!blobs) {
      return reply(404, '<?xml version="1.0" encoding="utf-8"?><Error><Code>ContainerNotFound</Code><Message>The specified container does not exist.</Message></Error>', {
        "x-ms-error-code": "ContainerNotFound",
      });
    }
    return reply(200, enumeration(`<Blobs>${blobs.map((name) => blobXml(name, service.blobsWrittenAt)).join("")}</Blobs>`), { "last-modified": lastModified });
  },
});

describe("Blob audio store telling what a Household holds", () => {
  it("tells nothing of a Household whose container is deleted after it was listed, and tells of the rest, counting the blobs it can't read a Meeting from", async () => {
    const deleted = HouseholdId.parse("3b9e4f1a-2c7d-4e8b-9a6f-1d2c3b4a5e6f");
    const standing = HouseholdId.parse("4d5e6f7a-8b9c-4d0e-8f1a-2b3c4d5e6f7a");
    const meetingId = MeetingId.parse("7a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d");
    const httpClient = makeStandInBlobService({
      listed: [`meeting-audio-${deleted}`, `meeting-audio-${standing}`],
      standing: { [`meeting-audio-${standing}`]: [`uploads/${meetingId}`, "uploads/unexpected", `uploads/${meetingId}/unexpected`] },
    });
    const store = makeBlobAudioStore({ connectionString: httpsAccount, containerPrefix: "meeting-audio", httpClient }, clock);

    expect(await store.householdsHoldingAudio()).toEqual([deleted, standing]);
    expect(await store.audioHeldFor(deleted)).toBeUndefined();
    expect(await store.audioHeldFor(standing)).toEqual({
      holdsKeptAudio: false,
      lastWrittenAt: new Date(lastModified),
      audio: [{ meetingId, slotNumber: 0, isKept: false }],
      unreadable: 2,
    });
  });
});

describe("Blob audio store telling when a Household's audio was last written", () => {
  it("answers a blob's time when it was written after its container", async () => {
    const householdId = HouseholdId.parse("4d5e6f7a-8b9c-4d0e-8f1a-2b3c4d5e6f7a");
    const container = `meeting-audio-${householdId}`;
    const httpClient = makeStandInBlobService({
      listed: [container],
      standing: { [container]: ["uploads/7a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d"] },
      blobsWrittenAt: "Sat, 21 Nov 2026 18:00:00 GMT",
    });
    const store = makeBlobAudioStore({ connectionString: httpsAccount, containerPrefix: "meeting-audio", httpClient }, clock);

    expect((await store.audioHeldFor(householdId))?.lastWrittenAt).toEqual(new Date("2026-11-21T18:00:00Z"));
  });
});

const answeringEveryRequest = (status: number, errorCode?: string): IHttpClient => ({
  sendRequest: async (request: WebResource): Promise<HttpOperationResponse> => ({
    request,
    status,
    headers: headersOf(errorCode ? { "content-type": "application/xml", "x-ms-error-code": errorCode } : {}),
    bodyAsText: errorCode
      ? `<?xml version="1.0" encoding="utf-8"?><Error><Code>${errorCode}</Code><Message>${errorCode}</Message></Error>`
      : "",
  }),
});

describe("Blob audio store when Blob Storage answers with an error", () => {
  const audio = {
    householdId: HouseholdId.parse("3b9e4f1a-2c7d-4e8b-9a6f-1d2c3b4a5e6f"),
    meetingId: MeetingId.parse("7a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d"),
    slotNumber: 1,
  };
  const storeAnswering = (httpClient: IHttpClient) =>
    makeBlobAudioStore({ connectionString: httpsAccount, containerPrefix: "meeting-audio", httpClient }, clock);

  it("deletes audio whose container is already gone without complaint", async () => {
    await expect(storeAnswering(answeringEveryRequest(404, "ContainerNotFound")).delete(audio)).resolves.toBeUndefined();
  });

  it("rejects a delete Blob Storage refuses for any other reason", async () => {
    await expect(storeAnswering(answeringEveryRequest(403, "AuthorizationFailure")).delete(audio)).rejects.toMatchObject({
      statusCode: 403,
    });
  });

  it("rejects a read slot Blob Storage refuses to describe the audio for, repeating no credential", async () => {
    const asking = storeAnswering(answeringEveryRequest(403, "AuthorizationFailure")).readSlotFor(
      audio,
      fifteenMinutesFrom(clock),
    );

    await expect(asking).rejects.toMatchObject({ statusCode: 403 });
    await expect(asking).rejects.not.toThrow(new RegExp(`${key}|sig=`));
  });

  it("rejects an inspection Blob Storage answers without a size", async () => {
    await expect(storeAnswering(answeringEveryRequest(200)).inspect(audio)).rejects.toThrow("without a size");
  });
});

describe("an upload slot's write credential", () => {
  const audio = {
    householdId: HouseholdId.parse("3b9e4f1a-2c7d-4e8b-9a6f-1d2c3b4a5e6f"),
    meetingId: MeetingId.parse("7a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d"),
    slotNumber: 1,
  };
  const signedProtocolsOf = async (emulator?: true) => {
    const store = makeBlobAudioStore(
      { connectionString: httpsAccount, containerPrefix: "meeting-audio", httpClient: answeringEveryRequest(201), ...(emulator ? { emulator } : {}) },
      clock,
    );
    const slot = await store.uploadSlotFor(audio, fifteenMinutesFrom(clock));
    return new URL(slot.url).searchParams.get("spr");
  };

  it("is signed for https only, since the URL carries it", async () => {
    expect(await signedProtocolsOf()).toBe("https");
  });

  it("is signed for http too only for the local emulator, which serves http", async () => {
    expect(await signedProtocolsOf(true)).toBe("https,http");
  });
});
