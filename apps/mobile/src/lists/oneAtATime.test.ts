import { makeOneAtATime, makeOneWaiting } from "./oneAtATime";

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

describe("makeOneWaiting", () => {
  it("keeps one step waiting however often it's asked, and runs one asked for since the last started", async () => {
    const inTurn = makeOneAtATime();
    const oneWaiting = makeOneWaiting(inTurn);
    const happened: string[] = [];
    let endFirst = () => {};
    const refresh = (name: string) => async () => {
      happened.push(name);
    };
    const first = oneWaiting(async () => {
      happened.push("first");
      await new Promise<void>((end) => (endFirst = end));
    });
    await new Promise((settled) => setImmediate(settled));

    const asked = [oneWaiting(refresh("second")), oneWaiting(refresh("third")), oneWaiting(refresh("fourth"))];
    const change = inTurn(refresh("change"));
    endFirst();
    await Promise.all([first, ...asked, change]);

    expect(happened).toEqual(["first", "second", "change"]);
  });
});
