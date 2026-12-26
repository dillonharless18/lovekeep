import { describe, expect, it } from "vitest";
import { makeStorageQueueWorkQueue } from "./storage-queue-work-queue";

const key = "c3RvcmFnZS1rZXk=";
const queueFor = (connectionString: string, emulator?: true) =>
  makeStorageQueueWorkQueue({ connectionString, queueName: "work", ...(emulator ? { emulator } : {}) });

describe("Storage Queue work queue, before it talks to Queue Storage", () => {
  it("refuses an http account unless told it's the emulator, without repeating the secret", () => {
    const http = `DefaultEndpointsProtocol=http;AccountName=lovekeepdev;AccountKey=${key};EndpointSuffix=core.windows.net`;

    expect(() => queueFor(http)).toThrow(/https/);
    expect(() => queueFor(http)).not.toThrow(new RegExp(key));
    expect(() => queueFor(http, true)).not.toThrow();
  });

  it("refuses a connection string it can't read with the same error, without repeating the secret", () => {
    const read = () => queueFor(`AccountKey=${key}`);

    expect(read).toThrow("work queue connection string");
    expect(read).not.toThrow(new RegExp(key));
  });

  it("accepts an https account", () => {
    expect(() =>
      queueFor(`DefaultEndpointsProtocol=https;AccountName=lovekeepdev;AccountKey=${key};EndpointSuffix=core.windows.net`),
    ).not.toThrow();
  });
});
