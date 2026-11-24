import { describe, expect, it } from "vitest";
import { makeFakeClock } from "../clock/fake-clock";
import { makeBlobAudioStore } from "./blob-audio-store";

const key = "c3RvcmFnZS1rZXk=";
const clock = makeFakeClock(new Date("2026-11-20T17:00:00Z"));
const storeFor = (connectionString: string, emulator?: true) =>
  makeBlobAudioStore({ connectionString, containerPrefix: "meeting-audio", ...(emulator ? { emulator } : {}) }, clock);

describe("Blob audio store, before it talks to Blob Storage", () => {
  it.each([
    [
      "a repeated protocol, http first",
      `DefaultEndpointsProtocol=http;DefaultEndpointsProtocol=https;AccountName=kindev;AccountKey=${key};EndpointSuffix=core.windows.net`,
    ],
    [
      "a doubled blob endpoint, http first",
      `DefaultEndpointsProtocol=https;AccountName=kindev;AccountKey=${key};BlobEndpoint=http://kindev.blob.core.windows.net;BlobEndpoint=https://kindev.blob.core.windows.net`,
    ],
    ["the development storage shortcut", `UseDevelopmentStorage=true;AccountName=kindev;AccountKey=${key}`],
  ])("refuses %s, whose client would use http, unless told it's the emulator", (_, connectionString) => {
    expect(() => storeFor(connectionString)).toThrow(/https/);
    expect(() => storeFor(connectionString)).not.toThrow(new RegExp(key));
    expect(() => storeFor(connectionString, true)).not.toThrow();
  });

  it("refuses a blob endpoint with no protocol with its own error, without repeating the secret", () => {
    const read = () => storeFor(`BlobEndpoint=https://kindev.blob.core.windows.net;AccountName=kindev;AccountKey=${key}`);

    expect(read).toThrow("audio storage connection string");
    expect(read).not.toThrow(new RegExp(key));
  });

  it("accepts an https account", () => {
    expect(() =>
      storeFor(`DefaultEndpointsProtocol=https;AccountName=kindev;AccountKey=${key};EndpointSuffix=core.windows.net`),
    ).not.toThrow();
  });
});
