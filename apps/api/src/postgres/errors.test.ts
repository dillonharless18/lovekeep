import { describe, expect, it } from "vitest";
import { describeWithoutMessage } from "./errors";

describe("describeWithoutMessage", () => {
  it("gives an error's name and code", () => {
    expect(describeWithoutMessage(Object.assign(new Error("connect ECONNREFUSED 10.0.0.1"), { code: "ECONNREFUSED" }))).toBe(
      "Error ECONNREFUSED",
    );
  });

  it.each([
    ["timeout exceeded when trying to connect", "Error: the database didn't answer in time"],
    ["timeout expired", "Error: the database didn't answer in time"],
    ["Connection terminated due to connection timeout", "Error: the database didn't answer in time"],
    ["Query read timeout", "Error: the database didn't answer in time"],
    ["The server does not support SSL connections", "Error: no TLS connection could be made"],
    ["There was an error establishing an SSL connection", "Error: no TLS connection could be made"],
    ["Connection terminated unexpectedly", "Error: the connection was lost"],
  ])("words %j, which carries no code", (message, words) => {
    expect(describeWithoutMessage(new Error(message))).toBe(words);
  });

  it("gives only the name of an error it has no words for", () => {
    expect(describeWithoutMessage(new Error("bad address postgres://lovekeep:secret@db"))).toBe("Error");
  });
});
