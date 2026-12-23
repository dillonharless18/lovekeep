import { makeOneAtATime } from "./oneAtATime";

describe("makeOneAtATime", () => {
  it("starts a second step only once the first has ended", async () => {
    const inTurn = makeOneAtATime();
    const happened: string[] = [];
    let endFirst = () => {};
    const first = inTurn(async () => {
      await new Promise<void>((end) => (endFirst = end));
      happened.push("first ended");
    });
    const second = inTurn(async () => {
      happened.push("second started");
      return "second's answer";
    });

    await new Promise((settled) => setImmediate(settled));
    expect(happened).toEqual([]);
    endFirst();

    expect(await second).toBe("second's answer");
    await first;
    expect(happened).toEqual(["first ended", "second started"]);
  });

  it("rejects for the caller whose step failed, and still runs the next", async () => {
    const inTurn = makeOneAtATime();
    const failing = inTurn(async () => {
      throw new Error("The first step failed");
    });
    const next = inTurn(async () => "next's answer");

    await expect(failing).rejects.toThrow("The first step failed");
    expect(await next).toBe("next's answer");
  });
});
