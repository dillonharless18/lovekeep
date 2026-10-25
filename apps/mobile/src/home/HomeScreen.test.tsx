import { CoupleId, type CoupleView } from "@huddle/shared";
import { render, screen } from "@testing-library/react-native";
import { makeFakeHuddleApi } from "../api/fake-huddle-api";
import { initI18n } from "../i18n";
import { HomeScreen } from "./HomeScreen";

const alexAndSam: CoupleView = {
  id: CoupleId.parse("3b9e4f1a-2c7d-4e8b-9a6f-1d2c3b4a5e6f"),
  memberNames: ["Alex", "Sam"],
};

beforeAll(async () => {
  await initI18n("en");
});

describe("HomeScreen", () => {
  it("welcomes the Couple by name", async () => {
    const api = makeFakeHuddleApi({ couples: [alexAndSam] });

    await render(<HomeScreen api={api} coupleId={alexAndSam.id} />);

    expect(await screen.findByText("Welcome, Alex & Sam")).toBeOnTheScreen();
  });

  it("says so when the Couple can't be loaded", async () => {
    const api = makeFakeHuddleApi({ couples: [], unreachable: true });

    await render(<HomeScreen api={api} coupleId={alexAndSam.id} />);

    expect(
      await screen.findByText("We couldn't reach Huddle. Please try again."),
    ).toBeOnTheScreen();
  });
});
