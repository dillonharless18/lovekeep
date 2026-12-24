import { err } from "@kin/shared";
import { fireEvent, screen } from "@testing-library/react-native";
import { initI18n } from "../i18n";
import { alexWithSamNotYetJoined } from "../test-support/couple";
import { press } from "../test-support/on-screen";
import { renderAppWith } from "../test-support/render-app";

beforeAll(async () => {
  await initI18n("en");
});

const UNREACHABLE = "We couldn't reach Kin. Please try again.";

describe("when an answer says the Household may be gone, but Kin can't be reached to check", () => {
  const alexOnHome = async () => {
    const couple = await alexWithSamNotYetJoined();
    const api = { ...couple.api, getMeetingSchedule: async () => err("household-not-set-up") };
    await renderAppWith(couple.phoneOf(couple.alex, { api }));
    await screen.findByText("Welcome, Alex & Sam");
    couple.api.setUnreachable(new Set(["getHousehold"]));
    return couple;
  };

  it("offers Try again on the screen that asked", async () => {
    await alexOnHome();

    await press("Schedule");

    expect(await screen.findByText(UNREACHABLE)).toBeOnTheScreen();
    expect(screen.getByRole("button", { name: "Try again" })).toBeEnabled();
    expect(screen.getByRole("header", { name: "Meeting schedule" })).toBeOnTheScreen();
  });

  it("offers Try again beside the Topics, keeping what was typed", async () => {
    const { api, alex } = await alexOnHome();
    api.endSession(alex);

    await fireEvent.changeText(screen.getByLabelText("New topic"), "Daycare costs");
    await press("Add");

    expect(await screen.findByText(UNREACHABLE)).toBeOnTheScreen();
    expect(screen.getByRole("button", { name: "Try again" })).toBeEnabled();
    expect(screen.getByLabelText("New topic")).toHaveDisplayValue("Daycare costs");
  });
});
