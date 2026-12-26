import {
  afterRefreshFailed,
  failureAfterClosing,
  failureAfterTopCleared,
  goneCountsAsRemoved,
  itemAskedAbout,
  problemShown,
  withAdded,
  withRemoved,
  withReplaced,
} from "./core";

const weekend = { id: "1", text: "Plan a weekend away" };
const daycare = { id: "2", text: "Daycare costs" };
const swimming = { id: "3", text: "Swim lessons" };
const list = [weekend, daycare, swimming];

describe("a list after a change", () => {
  it("puts an added item at the end", () => {
    const piano = { id: "4", text: "Piano lessons" };

    expect(withAdded(list, piano)).toEqual([weekend, daycare, swimming, piano]);
  });

  it("replaces an edited item where it stands", () => {
    const edited = { ...daycare, text: "Daycare costs next year" };

    expect(withReplaced(list, edited)).toEqual([weekend, edited, swimming]);
  });

  it("drops a removed item", () => {
    expect(withRemoved(list, daycare.id)).toEqual([weekend, swimming]);
  });

  it("leaves the list as it was for an item it doesn't hold", () => {
    expect(withReplaced(list, { id: "9", text: "Gone" })).toEqual(list);
    expect(withRemoved(list, "9")).toEqual(list);
  });
});

describe("afterRefreshFailed", () => {
  it("keeps the items already on screen when Lovekeep can't be reached", () => {
    expect(afterRefreshFailed({ kind: "load-failed" }, list)).toEqual({ kind: "keep-items" });
    expect(afterRefreshFailed({ kind: "load-failed" }, [])).toEqual({ kind: "keep-items" });
  });

  it("says the load failed when no items have loaded yet", () => {
    expect(afterRefreshFailed({ kind: "load-failed" }, undefined)).toEqual({ kind: "load-failed" });
  });

  it("still checks the session when Lovekeep says it may have ended", () => {
    expect(afterRefreshFailed({ kind: "check-session" }, list)).toEqual({ kind: "check-session" });
  });
});

describe("goneCountsAsRemoved", () => {
  it("takes one that's already gone as removed, and any other failure as it is", () => {
    const unreachable = { ok: false, error: "unreachable" } as const;

    expect(goneCountsAsRemoved({ ok: false, error: "topic-not-found" }, "topic-not-found")).toEqual({ ok: true, value: undefined });
    expect(goneCountsAsRemoved<"topic-not-found" | "unreachable">(unreachable, "topic-not-found")).toEqual(unreachable);
    expect(goneCountsAsRemoved({ ok: true, value: undefined }, "topic-not-found")).toEqual({ ok: true, value: undefined });
  });
});

describe("a question about one item", () => {
  const failedRemoval = { problem: "unreachable", about: { kind: "item", id: daycare.id } } as const;
  const failedAdd = { problem: "unreachable" } as const;
  const atTheTop = { atTheTop: "unreachable", besideTheQuestion: undefined };

  it("is open only while the list holds the item", () => {
    expect(itemAskedAbout(list, daycare.id)).toBe(daycare.id);
    expect(itemAskedAbout([weekend], daycare.id)).toBeUndefined();
    expect(itemAskedAbout(list, undefined)).toBeUndefined();
    expect(itemAskedAbout(undefined, daycare.id)).toBeUndefined();
  });

  it("shows a failure about its item beside it, and nothing at the top", () => {
    expect(problemShown(failedRemoval, daycare.id)).toEqual({ atTheTop: undefined, besideTheQuestion: "unreachable" });
  });

  it.each([
    ["about no item, with a question open", failedAdd, daycare.id],
    ["about no item, with none open", failedAdd, undefined],
    ["about another item", failedRemoval, weekend.id],
    ["whose question has closed or whose item has gone", failedRemoval, undefined],
  ])("shows a failure %s at the top", (_, failure, asked) => {
    expect(problemShown(failure, asked)).toEqual(atTheTop);
  });

  it("shows a failure to add an item only where it was being added, whatever question is open", () => {
    const whereAdding = { atTheTop: undefined, besideTheQuestion: undefined, whereAdding: "unreachable" };

    expect(problemShown({ problem: "unreachable", about: { kind: "adding" } }, daycare.id)).toEqual(whereAdding);
    expect(problemShown({ problem: "unreachable", about: { kind: "adding" } }, undefined)).toEqual(whereAdding);
  });

  it("clears only a failure about its item when it closes", () => {
    expect(failureAfterClosing(failedRemoval, daycare.id)).toBeUndefined();
    expect(failureAfterClosing(failedRemoval, weekend.id)).toBe(failedRemoval);
    expect(failureAfterClosing(failedRemoval, undefined)).toBe(failedRemoval);
    expect(failureAfterClosing(failedAdd, daycare.id)).toBe(failedAdd);
    expect(failureAfterClosing(failedAdd, undefined)).toBe(failedAdd);
  });

  it("keeps the failure beside it when the one at the top is cleared", () => {
    expect(failureAfterTopCleared(failedRemoval, daycare.id)).toBe(failedRemoval);
    expect(failureAfterTopCleared(failedRemoval, weekend.id)).toBeUndefined();
    expect(failureAfterTopCleared(failedRemoval, undefined)).toBeUndefined();
    expect(failureAfterTopCleared(failedAdd, daycare.id)).toBeUndefined();
    expect(failureAfterTopCleared(undefined, daycare.id)).toBeUndefined();
  });
});
