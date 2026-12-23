import { fireEvent, render, screen } from "@testing-library/react-native";
import { Keyboard, ScrollView, TextInput, type MeasureInWindowOnSuccessCallback } from "react-native";
import { initI18n } from "../i18n";
import { ancestorsOf } from "../test-support/ancestors";
import { Button } from "./Button";
import { Checkbox } from "./Checkbox";
import { Choice } from "./Choice";
import { Screen } from "./Surfaces";
import { Switch } from "./Switch";
import { Text } from "./Text";
import { TextField } from "./TextField";

beforeAll(async () => {
  await initI18n("en");
});

afterEach(() => {
  jest.restoreAllMocks();
  jest.clearAllMocks();
});

// A mock, since the test renderer has no keyboard whose state could show it closed.
const spyOnClosingTheKeyboard = () => jest.spyOn(Keyboard, "dismiss").mockImplementation(() => {});

const scrollViewAround = (text: string) => {
  const scrollView = ancestorsOf(screen.getByText(text)).find(({ type }) => type === "RCTScrollView");
  if (!scrollView) throw new Error(`"${text}" isn't in a scroll view`);
  return scrollView;
};

describe("the keyboard", () => {
  it("closes on a tap outside a field, number pads included", async () => {
    const closeKeyboard = spyOnClosingTheKeyboard();
    await render(
      <Screen>
        <Text>Important dates</Text>
        <TextField label="Day" keyboardType="number-pad" />
      </Screen>,
    );

    await fireEvent.press(screen.getByText("Important dates"));

    expect(closeKeyboard).toHaveBeenCalled();
  });

  it("closes when the screen is scrolled", async () => {
    await render(
      <Screen>
        <Text>Important dates</Text>
      </Screen>,
    );

    expect(scrollViewAround("Important dates").props.keyboardDismissMode).toBe("on-drag");
  });

  it.each([
    ["a button", <Button key="button" label="Tap me" onPress={() => {}} />],
    ["a choice", <Choice key="choice" label="Tap me" selected={false} onPress={() => {}} />],
    ["a checkbox", <Checkbox key="checkbox" label="Tap me" checked={false} disabled={false} onPress={() => {}} />],
  ])("closes on a tap on %s", async (_, control) => {
    const closeKeyboard = spyOnClosingTheKeyboard();
    await render(control);

    await fireEvent.press(screen.getByLabelText("Tap me"));

    expect(closeKeyboard).toHaveBeenCalled();
  });

  it("closes on a switch, which still switches", async () => {
    const closeKeyboard = spyOnClosingTheKeyboard();
    const switchedTo: boolean[] = [];
    await render(<Switch accessibilityLabel="Private" value={false} onValueChange={(value) => switchedTo.push(value)} />);

    await fireEvent(screen.getByRole("switch", { name: "Private" }), "valueChange", true);

    expect(closeKeyboard).toHaveBeenCalled();
    expect(switchedTo).toEqual([true]);
  });
});

describe("a focused field flush against the keyboard", () => {
  const keyboardAppears = { endCoordinates: { screenX: 0, screenY: 500, width: 400, height: 300 } };

  // Mocks, since the test renderer lays nothing out: it can neither measure a field nor scroll.
  const layFieldsOutEndingAt = (bottom: number) =>
    jest
      .spyOn(TextInput.prototype, "measureInWindow")
      .mockImplementation((report) => (report as MeasureInWindowOnSuccessCallback)(0, bottom - 44, 300, 44));
  const spyOnScrolling = () => jest.spyOn(ScrollView.prototype, "scrollTo").mockImplementation(() => {});

  it("is scrolled up from where the screen was scrolled to, leaving a gap", async () => {
    layFieldsOutEndingAt(500);
    const scrollTo = spyOnScrolling();
    await render(
      <Screen>
        <TextField label="Day" keyboardType="number-pad" />
      </Screen>,
    );

    await fireEvent(screen.getByLabelText("Day"), "focus");
    await fireEvent(scrollViewAround("Day"), "scroll", { nativeEvent: { contentOffset: { x: 0, y: 120 } } });
    await fireEvent(scrollViewAround("Day"), "keyboardDidShow", keyboardAppears);

    expect(scrollTo).toHaveBeenCalledWith({ y: 136, animated: true });
  });

  it("leaves a screen alone when the field isn't on it or has lost focus", async () => {
    layFieldsOutEndingAt(500);
    const scrollTo = spyOnScrolling();
    await render(
      <>
        <Screen>
          <Text>Home, behind</Text>
        </Screen>
        <Screen>
          <TextField label="Day" keyboardType="number-pad" />
        </Screen>
      </>,
    );

    await fireEvent(screen.getByLabelText("Day"), "focus");
    await fireEvent(scrollViewAround("Home, behind"), "keyboardDidShow", keyboardAppears);
    await fireEvent(screen.getByLabelText("Day"), "blur");
    await fireEvent(scrollViewAround("Day"), "keyboardDidShow", keyboardAppears);

    expect(scrollTo).not.toHaveBeenCalled();
  });
});
