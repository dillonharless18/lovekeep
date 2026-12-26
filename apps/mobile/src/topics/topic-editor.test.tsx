import { err, type TopicView } from "@lovekeep/shared";
import { act, fireEvent, screen } from "@testing-library/react-native";
import type { LovekeepApi } from "../api/ports";
import { initI18n } from "../i18n";
import { alexsPhone, bothJoined, type Couple } from "../test-support/couple";
import { press } from "../test-support/on-screen";

beforeAll(async () => {
  await initI18n("en");
});

const UNREACHABLE = "We couldn't reach Lovekeep. Please try again.";
const TEXT_REQUIRED = "Type something to talk about first.";

const added = async ({ api }: Couple, author: Couple["alex"], text: string, isPrivate = false): Promise<TopicView> => {
  const topic = await api.addTopic(author, { text, private: isPrivate });
  if (!topic.ok) throw new Error(topic.error);
  return topic.value;
};

const samRecordsConsent = async ({ api, sam }: Couple) => {
  const started = await api.startMeeting(sam);
  if (!started.ok) throw new Error(started.error);
  await api.recordConsent(sam, started.value.id);
};

const kept = async ({ api, alex }: Couple) => {
  const listed = await api.listTopics(alex);
  if (!listed.ok) throw new Error(listed.error);
  return listed.value.topics.map((topic) => ({ text: topic.text, private: topic.private }));
};

const editorWords = () => screen.getByLabelText("Edit topic");
const editorIsOpen = () => screen.queryByLabelText("Edit topic") !== null;
const type = (words: string) => fireEvent.changeText(editorWords(), words);
const privateSwitch = () => screen.getByRole("switch", { name: "Private" });
const setPrivate = (value: boolean) => fireEvent(privateSwitch(), "valueChange", value);

const losingRepliesToEdits = ({ api }: Couple) => {
  let losing = true;
  const updateTopic: LovekeepApi["updateTopic"] = async (...edit) => {
    const answer = await api.updateTopic(...edit);
    return losing ? err("unreachable") : answer;
  };
  return {
    api: { ...api, updateTopic },
    repliesArrive: () => {
      losing = false;
    },
  };
};

describe("Private", () => {
  it.each([
    ["an untouched Save", "Daycare"],
    ["a Save of new words", "Daycare costs"],
  ])("stays on through %s when it was turned on from another phone", async (_, words) => {
    const couple = await bothJoined();
    const { id } = await added(couple, couple.alex, "Daycare");
    await alexsPhone(couple);
    await press("Edit “Daycare”");
    await couple.api.updateTopic(couple.alex, id, { private: true });

    await type(words);
    await press("Save");

    expect(editorIsOpen()).toBe(false);
    expect(await kept(couple)).toEqual([{ text: words, private: true }]);
  });

  it("stays on through a Save of new words when the reply to turning it on was lost", async () => {
    const couple = await bothJoined();
    await added(couple, couple.alex, "Daycare");
    const { api, repliesArrive } = losingRepliesToEdits(couple);
    await alexsPhone(couple, { api });
    await press("Edit “Daycare”");
    await setPrivate(true);
    await press("Save");
    expect(await screen.findByText(UNREACHABLE)).toBeOnTheScreen();
    repliesArrive();

    await press("Cancel");
    await press("Edit “Daycare”");
    await type("Daycare costs");
    await press("Save");

    expect(await kept(couple)).toEqual([{ text: "Daycare costs", private: true }]);
  });

  it("is on again once turned back on after the reply to turning it off was lost", async () => {
    const couple = await bothJoined();
    await added(couple, couple.alex, "Daycare", true);
    const { api, repliesArrive } = losingRepliesToEdits(couple);
    await alexsPhone(couple, { api });
    await press("Edit “Daycare”");
    await setPrivate(false);
    await press("Save");
    expect(await kept(couple)).toEqual([{ text: "Daycare", private: false }]);
    repliesArrive();

    await setPrivate(true);
    await press("Save");

    expect(editorIsOpen()).toBe(false);
    expect(await kept(couple)).toEqual([{ text: "Daycare", private: true }]);
  });

  describe("is on after a Save with its switch on", () => {
    const editingPrivateDaycare = async (overrides: (couple: Couple) => { readonly api?: LovekeepApi } = () => ({})) => {
      const couple = await bothJoined();
      const { id } = await added(couple, couple.alex, "Daycare", true);
      await alexsPhone(couple, overrides(couple));
      await press("Edit “Daycare”");
      const madePublicElsewhere = () => couple.api.updateTopic(couple.alex, id, { private: false });
      return { couple, madePublicElsewhere };
    };

    const reopenedAfterLosingTheReplyToTurningItOff = async () => {
      let repliesArrive = () => {};
      const { couple } = await editingPrivateDaycare((of) => {
        const losing = losingRepliesToEdits(of);
        repliesArrive = losing.repliesArrive;
        return { api: losing.api };
      });
      await setPrivate(false);
      await press("Save");
      expect(await kept(couple)).toEqual([{ text: "Daycare", private: false }]);
      repliesArrive();
      await press("Cancel");
      await press("Edit “Daycare”");
      return couple;
    };

    it.each([
      ["an untouched Save", "Daycare"],
      ["a Save of new words", "Daycare costs"],
    ])("reopened after a lost reply to turning it off: %s", async (_, words) => {
      const couple = await reopenedAfterLosingTheReplyToTurningItOff();

      await type(words);
      await press("Save");

      expect(editorIsOpen()).toBe(false);
      expect(await kept(couple)).toEqual([{ text: words, private: true }]);
    });

    it("reopened after a lost reply to turning it off, then flipped off and on", async () => {
      const couple = await reopenedAfterLosingTheReplyToTurningItOff();

      await setPrivate(false);
      await setPrivate(true);
      await press("Save");

      expect(await kept(couple)).toEqual([{ text: "Daycare", private: true }]);
    });

    it("made public from another phone while new words were typed", async () => {
      const { couple, madePublicElsewhere } = await editingPrivateDaycare();
      await madePublicElsewhere();

      await type("Daycare costs");
      await press("Save");

      expect(await kept(couple)).toEqual([{ text: "Daycare costs", private: true }]);
    });

    it("made public from another phone between flipping it off and on", async () => {
      const { couple, madePublicElsewhere } = await editingPrivateDaycare();
      await setPrivate(false);
      await madePublicElsewhere();

      await setPrivate(true);
      await press("Save");

      expect(await kept(couple)).toEqual([{ text: "Daycare", private: true }]);
    });
  });

  it.each([
    ["on", true],
    ["off", false],
  ])("is turned %s by flipping it", async (_, value) => {
    const couple = await bothJoined();
    await added(couple, couple.alex, "Daycare", !value);
    await alexsPhone(couple);

    await press("Edit “Daycare”");
    await setPrivate(value);
    await press("Save");

    expect(editorIsOpen()).toBe(false);
    expect(await kept(couple)).toEqual([{ text: "Daycare", private: value }]);
  });

  it("stays as flipped while words are typed after it", async () => {
    const couple = await bothJoined();
    await added(couple, couple.alex, "Daycare");
    await alexsPhone(couple);
    await press("Edit “Daycare”");

    await setPrivate(true);
    await type("Daycare costs");
    expect(privateSwitch()).toHaveProp("value", true);
    await press("Save");

    expect(await kept(couple)).toEqual([{ text: "Daycare costs", private: true }]);
  });

  it("is off once turned back off, and words typed, after the reply to turning it on was lost", async () => {
    const couple = await bothJoined();
    await added(couple, couple.alex, "Daycare");
    const { api, repliesArrive } = losingRepliesToEdits(couple);
    await alexsPhone(couple, { api });
    await press("Edit “Daycare”");
    await setPrivate(true);
    await press("Save");
    expect(await kept(couple)).toEqual([{ text: "Daycare", private: true }]);
    repliesArrive();

    await setPrivate(false);
    await type("Daycare costs");
    await press("Save");

    expect(await kept(couple)).toEqual([{ text: "Daycare costs", private: false }]);
  });

  it("turned on by a Topic's author doesn't stop the partner's new words once Consent is given", async () => {
    const couple = await bothJoined();
    const { api, sam } = couple;
    const { id } = await added(couple, sam, "Rent");
    await samRecordsConsent(couple);
    await alexsPhone(couple);
    await press("Edit “Rent”");
    await api.updateTopic(sam, id, { private: true });

    await type("Rent in January");
    await press("Save");

    expect(editorIsOpen()).toBe(false);
    expect(await kept(couple)).toEqual([{ text: "Rent in January", private: true }]);
  });

  it("turned off by a Topic's author stays off through the partner's new words", async () => {
    const couple = await bothJoined();
    const { api, sam } = couple;
    const { id } = await added(couple, sam, "Rent", true);
    await samRecordsConsent(couple);
    await alexsPhone(couple);
    await press("Edit “Rent”");
    await api.updateTopic(sam, id, { private: false });

    await type("Rent in January");
    await press("Save");

    expect(editorIsOpen()).toBe(false);
    expect(await kept(couple)).toEqual([{ text: "Rent in January", private: false }]);
  });

  it("can't be flipped while a Save is waiting for its reply", async () => {
    const couple = await bothJoined();
    await added(couple, couple.alex, "Daycare", true);
    await alexsPhone(couple);
    await press("Edit “Daycare”");
    await setPrivate(false);
    expect(privateSwitch()).toHaveProp("disabled", false);
    const replyArrives = couple.api.holdReplies("updateTopic");

    await press("Save");

    expect(privateSwitch()).toHaveProp("disabled", true);
    await act(async () => replyArrives());
    expect(editorIsOpen()).toBe(false);
  });

  it("isn't offered on the partner's Topic", async () => {
    const couple = await bothJoined();
    await added(couple, couple.sam, "Rent");
    await alexsPhone(couple);

    await press("Edit “Rent”");

    expect(editorWords()).toBeOnTheScreen();
    expect(screen.queryByRole("switch", { name: "Private" })).not.toBeOnTheScreen();
  });
});

describe("an open editor", () => {
  const editingDaycare = async () => {
    const couple = await bothJoined();
    const groceries = await added(couple, couple.sam, "Groceries");
    const daycare = await added(couple, couple.alex, "Daycare");
    const rent = await added(couple, couple.sam, "Rent");
    const { backToLovekeep } = await alexsPhone(couple);
    await press("Edit “Daycare”");
    await type("Daycare on Mondays");
    return { ...couple, couple, groceries, daycare, rent, backToLovekeep };
  };

  it("keeps its half-typed words when the partner's rewording arrives", async () => {
    const { api, sam, daycare, backToLovekeep } = await editingDaycare();
    await api.updateTopic(sam, daycare.id, { text: "Nursery" });

    await backToLovekeep();

    expect(editorWords()).toHaveDisplayValue("Daycare on Mondays");
  });

  it("stays on its own Topic when the partner moves another", async () => {
    const { couple, api, sam, groceries, daycare, rent, backToLovekeep } = await editingDaycare();
    await api.reorderTopics(sam, [daycare.id, rent.id, groceries.id]);

    await backToLovekeep();
    expect(screen.queryByRole("button", { name: "Edit “Daycare”" })).not.toBeOnTheScreen();
    expect(screen.getByRole("button", { name: "Edit “Rent”" })).toBeOnTheScreen();
    await press("Save");

    expect((await kept(couple)).map(({ text }) => text)).toEqual(["Daycare on Mondays", "Rent", "Groceries"]);
  });

  it("stays open with its words when a Save can't reach Lovekeep", async () => {
    const { api } = await editingDaycare();
    api.setUnreachable(new Set(["updateTopic"]));

    await press("Save");

    expect(await screen.findByText(UNREACHABLE)).toBeOnTheScreen();
    expect(editorWords()).toHaveDisplayValue("Daycare on Mondays");
  });

  it("puts the old words back in Lovekeep when the reply to a Save of new ones was lost", async () => {
    const couple = await bothJoined();
    await added(couple, couple.alex, "Daycare");
    const { api, repliesArrive } = losingRepliesToEdits(couple);
    await alexsPhone(couple, { api });
    await press("Edit “Daycare”");
    await type("Nursery");
    await press("Save");
    expect(await kept(couple)).toEqual([{ text: "Nursery", private: false }]);
    repliesArrive();

    await type("Daycare");
    await press("Save");

    expect(await kept(couple)).toEqual([{ text: "Daycare", private: false }]);
  });

  it("stops showing a problem with its words once they're put back and saved", async () => {
    await editingDaycare();
    await type("  ");
    await press("Save");
    expect(await screen.findByText(TEXT_REQUIRED)).toBeOnTheScreen();

    await type("Daycare");
    await press("Save");

    expect(editorIsOpen()).toBe(false);
    expect(screen.queryByText(TEXT_REQUIRED)).not.toBeOnTheScreen();
  });
});
