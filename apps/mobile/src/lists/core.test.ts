import { withAdded, withRemoved, withReplaced } from "./core";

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
