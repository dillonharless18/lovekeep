import { fireEvent, render, screen } from "@testing-library/react-native";
import type { ReactElement } from "react";
import { Dimensions, Text as NativeText, StyleSheet } from "react-native";
import { initI18n } from "../i18n";
import { ancestorsOf, type RenderedElement } from "../test-support/ancestors";
import "../test-support/load-react-native";
import { Avatar, AvatarGroup } from "./Avatar";
import { Button } from "./Button";
import { Checkbox } from "./Checkbox";
import { Choice } from "./Choice";
import { LevelMeter } from "./LevelMeter";
import { CentredStage, ListRow, RowActions, Stack, Tile, TileRow } from "./Rows";
import { Card, Chip, Notice, Screen, ScrollAnchor } from "./Surfaces";
import { Heading, Text } from "./Text";
import { backgroundsAround } from "./backgrounds-around";
import { TextField } from "./TextField";
import { ThemeProvider } from "./ThemeProvider";
import { MIN_TOUCH_TARGET, sizes, spacing, themes, type ThemeScheme } from "./tokens";
import { UnreachableNotice } from "./UnreachableNotice";

beforeAll(async () => {
  await initI18n("en");
});

const renderIn = (scheme: ThemeScheme, element: ReactElement) =>
  render(<ThemeProvider scheme={scheme}>{element}</ThemeProvider>);

const hostTypesAround = (element: RenderedElement) =>
  ancestorsOf(element)
    .filter((node) => typeof node.type === "string")
    .map((node) => node.type);

const pressLog = () => {
  const presses: string[] = [];
  return { presses, record: (name: string) => () => presses.push(name) };
};

describe("Button", () => {
  it("runs its action when pressed", async () => {
    const { presses, record } = pressLog();
    await render(<Button label="Start a meeting now" onPress={record("start")} />);

    await fireEvent.press(screen.getByRole("button", { name: "Start a meeting now" }));

    expect(presses).toEqual(["start"]);
  });

  it("does nothing while disabled", async () => {
    const { presses, record } = pressLog();
    await render(<Button label="Save" disabled onPress={record("save")} />);

    await fireEvent.press(screen.getByRole("button", { name: "Save" }));

    expect(presses).toEqual([]);
    expect(screen.getByRole("button", { name: "Save" })).toBeDisabled();
  });

  it("names an icon-only button by its label", async () => {
    await render(<Button icon={<NativeText>×</NativeText>} accessibilityLabel="Close" onPress={() => {}} />);

    expect(screen.getByRole("button", { name: "Close" })).toBeOnTheScreen();
  });

  it("starts a labelled button's spoken name with its visible label, then its context (WCAG 2.1 SC 2.5.3 Label in Name)", async () => {
    await render(<Button label="Up" context="“Daycare costs”" onPress={() => {}} />);

    expect(screen.getByRole("button", { name: "Up “Daycare costs”" })).toHaveTextContent("Up");
  });

  it.each(["primary", "secondary", "destructive"] as const)("gives a %s button a full-size touch target", async (variant) => {
    await render(<Button label="Go" variant={variant} onPress={() => {}} />);

    expect(screen.getByRole("button", { name: "Go" })).toHaveStyle({
      minHeight: MIN_TOUCH_TARGET,
      minWidth: MIN_TOUCH_TARGET,
    });
  });
});

describe.each(["light", "dark"] as const)("colours in the %s theme", (scheme) => {
  const { colours, member } = themes[scheme];

  it("marks a destructive button in the destructive colour", async () => {
    await renderIn(scheme, <Button label="Delete" variant="destructive" onPress={() => {}} />);

    expect(screen.getByRole("button", { name: "Delete" })).toHaveStyle({ backgroundColor: colours.destructive });
    expect(screen.getByText("Delete")).toHaveStyle({ color: colours.onDestructive });
  });

  it("shows a Member's initial on their colour, named for them", async () => {
    await renderIn(scheme, <Avatar name="Sam" colour="teal" />);

    const avatar = screen.getByRole("image", { name: "Sam" });
    expect(avatar).toHaveTextContent("S");
    expect(avatar).toHaveStyle({ backgroundColor: member.teal.solid });
  });

  it("tints a Member's chip with their colour", async () => {
    await renderIn(scheme, <Chip label="2 from Alex" tone="coral" />);

    expect(screen.getByText("2 from Alex")).toHaveStyle({ color: member.coral.onTint });
  });

  it("writes muted text in the muted colour", async () => {
    await renderIn(scheme, <Text tone="muted">Sunday 30 November</Text>);

    expect(screen.getByText("Sunday 30 November")).toHaveStyle({ color: colours.muted });
  });

  it("outlines an unselected choice so it stands out from the ground", async () => {
    await renderIn(scheme, <Choice label="Every week" selected={false} onPress={() => {}} />);

    expect(screen.getByRole("radio", { name: "Every week" })).toHaveStyle({ borderColor: colours.outline });
  });

  it("lays a screen on the ground and a highlight card on the sand", async () => {
    await renderIn(
      scheme,
      <Screen>
        <Card tone="highlight">
          <Text>Worth remembering</Text>
        </Card>
      </Screen>,
    );

    expect(backgroundsAround(screen.getByText("Worth remembering"))).toEqual([colours.highlight, colours.ground]);
  });

  it("lays a danger card on the danger tint", async () => {
    await renderIn(
      scheme,
      <Card tone="dangerTint">
        <Text>Delete everything?</Text>
      </Card>,
    );

    expect(backgroundsAround(screen.getByText("Delete everything?"))).toEqual([colours.dangerTint]);
  });

  it("keeps a screen's footer on the ground, outside the scrolling content", async () => {
    await renderIn(
      scheme,
      <Screen footer={<Button label="Stop and upload" onPress={() => {}} />}>
        <Text>This meeting&apos;s agenda</Text>
      </Screen>,
    );

    const stop = screen.getByRole("button", { name: "Stop and upload" });
    expect(hostTypesAround(screen.getByText("This meeting's agenda"))).toContain("RCTScrollView");
    expect(hostTypesAround(stop)).not.toContain("RCTScrollView");
    expect(backgroundsAround(stop)).toEqual([colours.ground]);
  });
});

describe("at twice the system text size", () => {
  const usualWindow = Dimensions.get("window");
  beforeEach(() => Dimensions.set({ window: { ...usualWindow, fontScale: 2 }, screen: Dimensions.get("screen") }));
  afterEach(() => Dimensions.set({ window: usualWindow, screen: Dimensions.get("screen") }));

  it("grows an Avatar", async () => {
    await render(<Avatar name="Alex" colour="coral" size="large" />);

    expect(screen.getByRole("image", { name: "Alex" })).toHaveStyle({ width: 88, height: 88 });
  });

  it("grows a checkbox so its tick still fits inside the border", async () => {
    await render(<Checkbox label="Alex agrees" checked disabled={false} onPress={() => {}} />);

    const tick = screen.getByText("✓");
    expect(tick.parent).toHaveStyle({ width: 48, height: 48, borderWidth: 2 });
    expect(StyleSheet.flatten(tick.props.style).lineHeight * 2).toBeLessThanOrEqual(48 - 2 * 2);
  });
});

describe("Heading", () => {
  it("announces itself as a header", async () => {
    await render(<Heading>New topics</Heading>);

    expect(screen.getByRole("header", { name: "New topics" })).toBeOnTheScreen();
  });

  it("keeps the display level on one line, shrinking it to fit", async () => {
    await render(<Heading level="display">Lovekeep</Heading>);

    const heading = screen.getByRole("header", { name: "Lovekeep" });
    expect(heading).toHaveProp("numberOfLines", 1);
    expect(heading).toHaveProp("adjustsFontSizeToFit", true);
  });

  it.each(["title", "heading"] as const)("lets the %s level wrap at its full size", async (level) => {
    await render(<Heading level={level}>What we decided together last week</Heading>);

    const heading = screen.getByRole("header", { name: "What we decided together last week" });
    expect(heading).not.toHaveProp("numberOfLines", 1);
    expect(heading).not.toHaveProp("adjustsFontSizeToFit", true);
  });
});

describe("Text", () => {
  it("shows a display number in even-width digits, read out by its own label", async () => {
    await render(
      <Text variant="display" tabularNumbers accessibilityLabel="Recording for 12:48">
        12:48
      </Text>,
    );

    expect(screen.getByLabelText("Recording for 12:48")).toHaveStyle({ fontVariant: ["tabular-nums"] });
    expect(screen.queryByRole("header")).not.toBeOnTheScreen();
  });
});

describe("Chip", () => {
  it("can sit centred under what it labels", async () => {
    await render(<Chip label="Recording" align="center" />);

    expect(screen.getByText("Recording").parent).toHaveStyle({ alignSelf: "center" });
  });
});

describe("Notice", () => {
  it("announces an error", async () => {
    await render(<Notice tone="error" message="Lovekeep can't be reached." />);

    expect(screen.getByRole("alert")).toHaveTextContent("Lovekeep can't be reached.");
  });

  it("doesn't announce plain information", async () => {
    await render(<Notice message="Private topics appear here once you've both agreed to record the meeting and their author has shown them." />);

    expect(screen.queryByRole("alert")).toBeNull();
  });
});

describe("UnreachableNotice", () => {
  it("says Lovekeep couldn't be reached, and tries again when asked", async () => {
    let retries = 0;
    await render(<UnreachableNotice onRetry={() => (retries += 1)} />);

    expect(screen.getByRole("alert")).toHaveTextContent("We couldn't reach Lovekeep. Please try again.");
    await fireEvent.press(screen.getByRole("button", { name: "Try again" }));
    expect(retries).toBe(1);
  });
});

const TILE_ICON_GLYPH = "≡";
const MIN_ICON_TO_LABEL_GAP = 8;
const tileIcon = <NativeText>{TILE_ICON_GLYPH}</NativeText>;

describe("Tile", () => {
  it("is a button named by its label, with its icon hidden from assistive tech", async () => {
    const { presses, record } = pressLog();
    await render(<Tile label="Agenda" icon={tileIcon} onPress={record("agenda")} />);

    await fireEvent.press(screen.getByRole("button", { name: "Agenda" }));

    expect(presses).toEqual(["agenda"]);
    expect(screen.queryByText(TILE_ICON_GLYPH)).toBeNull();
  });

  it("keeps at least the minimum gap between its icon and a label that wraps", async () => {
    await render(<Tile label="Next meeting's agenda" icon={tileIcon} onPress={() => {}} />);

    expect(screen.getByRole("button", { name: "Next meeting's agenda" })).toHaveStyle({ gap: MIN_ICON_TO_LABEL_GAP });
  });
});

describe("TileRow", () => {
  it("stretches its tiles to one height, however far a label wraps", async () => {
    await render(
      <TileRow>
        <Tile label="Agenda" icon={tileIcon} onPress={() => {}} />
        <Tile label="Next meeting's agenda" icon={tileIcon} onPress={() => {}} />
      </TileRow>,
    );

    expect(screen.getByRole("button", { name: "Agenda" }).parent).toHaveStyle({ alignItems: "stretch" });
  });
});

describe("ListRow", () => {
  it("is a button when it has an action", async () => {
    await render(<ListRow title="Car insurance renews in January" onPress={() => {}} />);

    expect(screen.getByRole("button", { name: /Car insurance/ })).toHaveStyle({ minHeight: MIN_TOUCH_TARGET });
  });

  it("is plain content without one", async () => {
    await render(<ListRow title="Call the insurer" detail="by Friday" />);

    expect(screen.queryByRole("button")).toBeNull();
    expect(screen.getByText("by Friday")).toBeOnTheScreen();
  });

  it("holds its actions under its content", async () => {
    const { presses, record } = pressLog();
    await render(
      <ListRow title="Plan a weekend away" actions={<Button label="Edit" onPress={record("edit")} />} />,
    );

    await fireEvent.press(screen.getByRole("button", { name: "Edit" }));

    expect(presses).toEqual(["edit"]);
    expect(screen.getAllByRole("button")).toHaveLength(1);
  });

  it.each(["light", "dark"] as const)("sits on the %s theme's highlight when it marks a date", async (scheme) => {
    await renderIn(scheme, <ListRow title="Mum's birthday" tone="highlight" />);

    expect(backgroundsAround(screen.getByText("Mum's birthday"))).toContain(themes[scheme].colours.highlight);
  });

  it.each(["light", "dark"] as const)("writes a status in muted text in the %s theme", async (scheme) => {
    await renderIn(scheme, <ListRow title="Mum" status={{ text: "A reminder on the day" }} />);

    expect(screen.getByText("A reminder on the day")).toHaveStyle({ color: themes[scheme].colours.muted });
  });

  it.each(["light", "dark"] as const)("marks a flagged status in words on a chip in the %s theme", async (scheme) => {
    await renderIn(scheme, <ListRow title="Moved in" status={{ text: "Passed", flagged: true }} />);

    expect(backgroundsAround(screen.getByText("Passed"))[0]).toBe(themes[scheme].colours.fill);
  });
});

describe("TextField", () => {
  it("is found by its label and passes on what is typed", async () => {
    const typed: string[] = [];
    await render(<TextField label="Your name" value="" onChangeText={(text) => typed.push(text)} />);

    await fireEvent.changeText(screen.getByLabelText("Your name"), "Alex");

    expect(typed).toEqual(["Alex"]);
    expect(screen.getByLabelText("Your name")).toHaveStyle({ minHeight: MIN_TOUCH_TARGET });
  });

  it("announces its error", async () => {
    await render(<TextField label="Email" value="alex@" error="That email doesn't look right." />);

    expect(screen.getByRole("alert")).toHaveTextContent("That email doesn't look right.");
  });
});

describe("Checkbox and Choice", () => {
  it("reports a checkbox's state and gives it a full-size target", async () => {
    await render(<Checkbox label="Alex agrees" checked disabled={false} onPress={() => {}} />);

    const checkbox = screen.getByRole("checkbox", { name: "Alex agrees" });
    expect(checkbox).toBeChecked();
    expect(checkbox).toHaveStyle({ minHeight: MIN_TOUCH_TARGET });
  });

  it("shows a checkbox's details and reads them out after its label", async () => {
    const details = ["Speaker 2", "by Friday"];
    await render(<Checkbox label="Book the cabin" details={details} checked={false} disabled={false} onPress={() => {}} />);

    for (const detail of details) expect(screen.getByText(detail)).toBeOnTheScreen();
    expect(screen.getByRole("checkbox", { name: "Book the cabin" })).toHaveAccessibilityValue({ text: "Speaker 2. by Friday" });
  });

  it("reports a choice's selection and gives it a full-size target", async () => {
    await render(<Choice label="Every week" selected onPress={() => {}} />);

    const choice = screen.getByRole("radio", { name: "Every week" });
    expect(choice).toBeSelected();
    expect(choice).toHaveStyle({ minHeight: MIN_TOUCH_TARGET });
  });

  it("names what a choice is about, and shows a disabled one as disabled", async () => {
    await render(<Choice label="Sam" context="“Look at cabins”" selected={false} disabled onPress={() => {}} />);

    expect(screen.getByRole("radio", { name: "Sam “Look at cabins”" })).toBeDisabled();
    expect(screen.getByText("Sam")).toBeOnTheScreen();
  });

  it("keeps a full-size target for a choice with a one-letter label", async () => {
    await render(<Choice label="3" selected={false} onPress={() => {}} />);

    expect(screen.getByRole("radio", { name: "3" })).toHaveStyle({ minWidth: MIN_TOUCH_TARGET });
  });
});

describe("Stack", () => {
  it("spaces what it holds at the medium gap unless told a tighter one", async () => {
    await render(
      <>
        <Stack>
          <NativeText>Medium</NativeText>
        </Stack>
        <Stack gap="sm">
          <NativeText>Small</NativeText>
        </Stack>
      </>,
    );

    expect(screen.getByText("Medium").parent).toHaveStyle({ gap: spacing.md });
    expect(screen.getByText("Small").parent).toHaveStyle({ gap: spacing.sm });
  });
});

describe("AvatarGroup", () => {
  it("shows each Member's initial but leaves the names to the text beside it", async () => {
    await render(
      <AvatarGroup
        members={[
          { name: "Alex", colour: "coral" },
          { name: "Sam", colour: "teal" },
        ]}
      />,
    );

    expect(screen.getByText("A", { includeHiddenElements: true })).toBeOnTheScreen();
    expect(screen.getByText("S", { includeHiddenElements: true })).toBeOnTheScreen();
    expect(screen.queryByRole("image", { name: "Alex" })).not.toBeOnTheScreen();
  });
});

describe("ScrollAnchor", () => {
  it("reports where its content sits in the scroll view", async () => {
    const placed: number[] = [];
    await render(
      <ScrollAnchor onPlaced={(y) => placed.push(y)}>
        <NativeText>Topics</NativeText>
      </ScrollAnchor>,
    );

    await fireEvent(screen.getByText("Topics").parent!, "layout", { nativeEvent: { layout: { x: 0, y: 420, width: 1, height: 1 } } });

    expect(placed).toEqual([420]);
  });
});

describe("LevelMeter", () => {
  const meter = () => screen.queryByTestId("level-meter", { includeHiddenElements: true });
  const SILENCE = 0;
  const FULL_LEVEL = 1;

  it("draws one bar per level, from a floor for silence up to its full height", async () => {
    await render(<LevelMeter bars={[SILENCE, FULL_LEVEL]} colour="teal" />);

    const bars = meter()?.children ?? [];
    expect(bars).toHaveLength(2);
    expect(bars[0]).toHaveStyle({ height: sizes.levelMeter.barMinHeight });
    expect(bars[1]).toHaveStyle({ height: sizes.levelMeter.height });
  });

  it("sets its bars 6 pt apart", async () => {
    await render(<LevelMeter bars={[SILENCE, FULL_LEVEL]} colour="teal" />);

    expect(meter()).toHaveStyle({ gap: 6 });
  });

  it("draws nothing until there's a level", async () => {
    await render(<LevelMeter bars={[]} colour="teal" />);

    expect(meter()).toBeNull();
  });

  it.each(["light", "dark"] as const)("falls back to the muted colour without a Member in the %s theme", async (scheme) => {
    await renderIn(scheme, <LevelMeter bars={[0.5]} colour={undefined} />);

    expect(meter()?.children[0]).toHaveStyle({ backgroundColor: themes[scheme].colours.muted });
  });
});

describe("CentredStage", () => {
  it("centres what it holds", async () => {
    await render(
      <CentredStage>
        <NativeText>Recording</NativeText>
      </CentredStage>,
    );

    expect(screen.getByText("Recording").parent).toHaveStyle({ alignItems: "center" });
  });
});

describe("RowActions", () => {
  it("names each action with the row's context, and leaves out the ones that don't apply", async () => {
    const pressed: string[] = [];
    await render(
      <RowActions
        context="“Daycare costs”"
        busy={false}
        actions={[
          false,
          { label: "Edit", onPress: () => pressed.push("edit") },
          { label: "Delete", onPress: () => pressed.push("delete") },
        ]}
      />,
    );

    await fireEvent.press(screen.getByRole("button", { name: "Delete “Daycare costs”" }));
    expect(pressed).toEqual(["delete"]);
    expect(screen.getAllByRole("button").map((button) => button.props.accessibilityLabel)).toEqual([
      "Edit “Daycare costs”",
      "Delete “Daycare costs”",
    ]);
  });

  it("disables every action while the row is busy", async () => {
    await render(
      <RowActions
        context="“Daycare costs”"
        busy
        actions={[
          { label: "Edit", onPress: () => {} },
          { label: "Delete", onPress: () => {} },
        ]}
      />,
    );

    for (const button of screen.getAllByRole("button")) expect(button).toBeDisabled();
  });
});
