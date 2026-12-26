import { TimeZone, type LocalDate } from "@lovekeep/shared";
import { fireEvent, render, screen } from "@testing-library/react-native";
import { useState } from "react";
import { initI18n } from "../i18n";
import "../test-support/load-react-native";
import { pickOnPhone, pickTimeOnPhone } from "../test-support/phone-picker";
import { DateField, OptionalDateField, TimeField } from "./PickerField";
import { ThemeProvider } from "./ThemeProvider";
import { MIN_TOUCH_TARGET, themes, type ThemeScheme } from "./tokens";

beforeAll(async () => {
  await initI18n("en");
});

const chicago = TimeZone.parse("America/Chicago");

const MeetingTime = () => {
  const [time, setTime] = useState("19:00");
  return <TimeField label="Time" time={time} language="en" onPick={setTime} />;
};

const MeetingDate = () => {
  const [date, setDate] = useState("2026-12-24");
  return <DateField label="New date" date={date} timeZone={chicago} language="en" onPick={setDate} />;
};

const renderIn = (scheme: ThemeScheme) =>
  render(
    <ThemeProvider scheme={scheme}>
      <MeetingTime />
      <MeetingDate />
    </ThemeProvider>,
  );

const timeField = () => screen.getByRole("button", { name: "Time" });
const dateField = () => screen.getByRole("button", { name: "New date" });

describe("a field answered with the phone's picker", () => {
  it("reads out its label and its value, in the Household's language", async () => {
    await renderIn("light");

    expect(timeField()).toHaveAccessibilityValue({ text: "7:00 PM" });
    expect(dateField()).toHaveAccessibilityValue({ text: "Thursday, December 24, 2026" });
    expect(screen.getByText("7:00 PM")).toBeOnTheScreen();
  });

  it("opens the phone's picker when tapped, and closes it on Done or another tap", async () => {
    await renderIn("light");
    expect(timeField()).toBeCollapsed();

    await fireEvent.press(timeField());
    expect(timeField()).toBeExpanded();
    await fireEvent.press(screen.getByRole("button", { name: "Done Time" }));
    expect(screen.queryByTestId("Time picker")).not.toBeOnTheScreen();

    await fireEvent.press(timeField());
    await fireEvent.press(timeField());
    expect(screen.queryByTestId("Time picker")).not.toBeOnTheScreen();
  });

  it("opens a time picker on the field's time, in the zone it is read back in", async () => {
    await renderIn("light");

    await fireEvent.press(timeField());

    const picker = screen.getByTestId("Time picker");
    expect(picker).toHaveProp("mode", "time");
    expect(picker).toHaveProp("timeZoneName", "UTC");
    expect(picker).toHaveProp("date", Date.parse("2026-01-01T19:00:00.000Z"));
  });

  it("opens a date picker on the field's day, in the Household's zone", async () => {
    await renderIn("light");

    await fireEvent.press(dateField());

    const picker = screen.getByTestId("New date picker");
    expect(picker).toHaveProp("mode", "date");
    expect(picker).toHaveProp("timeZoneName", "America/Chicago");
    expect(picker).toHaveProp("date", Date.parse("2026-12-24T18:00:00.000Z"));
  });

  it("shows the time picked at once, before Done", async () => {
    await renderIn("light");

    await fireEvent.press(timeField());
    await pickTimeOnPhone("Time", "19:30");

    expect(timeField()).toHaveAccessibilityValue({ text: "7:30 PM" });
  });

  it("shows the day picked, as the Household's day", async () => {
    await renderIn("light");

    await fireEvent.press(dateField());
    await pickOnPhone("New date", new Date("2027-01-01T02:00:00.000Z"));

    expect(dateField()).toHaveAccessibilityValue({ text: "Thursday, December 31, 2026" });
  });

  it.each(["light", "dark"] as const)("puts the field and the phone's picker in the %s theme", async (scheme) => {
    await renderIn(scheme);
    const { colours } = themes[scheme];

    await fireEvent.press(timeField());

    expect(timeField()).toHaveStyle({ backgroundColor: colours.surface, minHeight: MIN_TOUCH_TARGET });
    expect(screen.getByText("7:00 PM")).toHaveStyle({ color: colours.ink });
    expect(screen.getByTestId("Time picker")).toHaveProp("themeVariant", scheme);
  });
});

describe("a date that may be left out", () => {
  const DueDate = (props: { readonly initial: LocalDate | null }) => {
    const [date, setDate] = useState(props.initial);
    return (
      <OptionalDateField label="By when" date={date} today="2026-11-21" timeZone={chicago} language="en" onPick={setDate} />
    );
  };

  const dueField = () => screen.getByRole("button", { name: "By when" });
  const clear = () => screen.queryByRole("button", { name: "Clear By when" });

  it("says there's no date, and offers nothing to clear", async () => {
    await render(<DueDate initial={null} />);

    expect(dueField()).toHaveAccessibilityValue({ text: "No date" });
    expect(clear()).not.toBeOnTheScreen();
  });

  it("takes today as soon as it opens, and keeps it on Done", async () => {
    await render(<DueDate initial={null} />);

    await fireEvent.press(dueField());
    expect(dueField()).toHaveAccessibilityValue({ text: "Saturday, November 21, 2026" });
    expect(dueField()).toBeExpanded();

    await fireEvent.press(screen.getByRole("button", { name: "Done By when" }));
    expect(dueField()).toHaveAccessibilityValue({ text: "Saturday, November 21, 2026" });
    expect(dueField()).toBeCollapsed();
  });

  it("keeps the date it has when it opens", async () => {
    await render(<DueDate initial="2026-12-11" />);

    await fireEvent.press(dueField());

    expect(dueField()).toHaveAccessibilityValue({ text: "Friday, December 11, 2026" });
  });

  it("keeps the picker open while a first date is picked", async () => {
    await render(<DueDate initial={null} />);

    await fireEvent.press(dueField());
    await pickOnPhone("By when", new Date("2026-12-11T18:00:00.000Z"));

    expect(dueField()).toHaveAccessibilityValue({ text: "Friday, December 11, 2026" });
    expect(dueField()).toBeExpanded();
  });

  it("is cleared in one tap, which closes the picker, and can be picked again", async () => {
    await render(<DueDate initial="2026-12-11" />);

    await fireEvent.press(dueField());
    await fireEvent.press(clear()!);
    expect(dueField()).toHaveAccessibilityValue({ text: "No date" });
    expect(dueField()).toBeCollapsed();

    await fireEvent.press(dueField());
    await pickOnPhone("By when", new Date("2026-12-11T18:00:00.000Z"));
    expect(dueField()).toHaveAccessibilityValue({ text: "Friday, December 11, 2026" });
  });
});
