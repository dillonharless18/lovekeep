import { screen } from "@testing-library/react-native";
import { initI18n } from "../i18n";
import { alexsPhone, alexWithSamNotYetJoined, bothJoined, choosesLoveLanguages, type Couple } from "../test-support/couple";
import { press } from "../test-support/on-screen";

beforeAll(async () => {
  await initI18n("en");
});

const CREDIT =
  "The idea of love languages comes from Gary Chapman's book The 5 Love Languages. These descriptions are Lovekeep's own.";

const alexOpensTheHousehold = async (couple: Couple) => {
  const phone = await alexsPhone(couple);
  await press("Edit names");
  await screen.findByRole("header", { name: "Love languages" });
  return phone;
};

describe("the Household screen", () => {
  it("says under each partner's name that nothing is set yet", async () => {
    await alexOpensTheHousehold(await alexWithSamNotYetJoined());

    expect(screen.getByRole("button", { name: "Alex: Not set yet" })).toBeOnTheScreen();
    expect(screen.getByRole("button", { name: "Sam: Not set yet" })).toBeOnTheScreen();
  });

  it("shows both partners', first then second, and what the other phone sets meanwhile", async () => {
    const couple = await bothJoined();
    await choosesLoveLanguages(couple, couple.alex, ["physical-touch"]);
    const { backToLovekeep } = await alexOpensTheHousehold(couple);
    expect(screen.getByRole("button", { name: "Alex: Physical touch" })).toBeOnTheScreen();

    await choosesLoveLanguages(couple, couple.sam, ["quality-time", "acts-of-service"]);
    await backToLovekeep();

    expect(await screen.findByRole("button", { name: "Sam: Quality time, then Acts of service" })).toBeOnTheScreen();
  });
});

describe("what each Love language means", () => {
  it("describes all five and credits the book once", async () => {
    await alexOpensTheHousehold(await bothJoined());

    await press("What each one means");

    expect(await screen.findByRole("header", { name: "What each love language means" })).toBeOnTheScreen();
    for (const name of ["Words of affirmation", "Quality time", "Receiving gifts", "Acts of service", "Physical touch"]) {
      expect(screen.getByRole("header", { name })).toBeOnTheScreen();
    }
    expect(screen.getByText(/^Feeling loved when someone makes the day easier/)).toBeOnTheScreen();
    expect(screen.getAllByText(/Gary Chapman/)).toHaveLength(1);
    expect(screen.getByText(CREDIT)).toBeOnTheScreen();
  });

  it("opens from a partner's Love languages, says whose each one is, and leads back", async () => {
    const couple = await bothJoined();
    await choosesLoveLanguages(couple, couple.alex, ["acts-of-service", "quality-time"]);
    await choosesLoveLanguages(couple, couple.sam, ["quality-time"]);
    await alexOpensTheHousehold(couple);

    await press("Sam: Quality time");

    expect(await screen.findByText("Sam's first")).toBeOnTheScreen();
    expect(screen.getByText("Your first")).toBeOnTheScreen();
    expect(screen.getByText("Your second")).toBeOnTheScreen();
    expect(screen.queryByText("Sam's second")).not.toBeOnTheScreen();
    await press("Back");
    expect(await screen.findByRole("header", { name: "Your names" })).toBeOnTheScreen();
  });
});
