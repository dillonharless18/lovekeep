import { useImperativeHandle, useRef, type ReactNode, type Ref } from "react";
import { ScrollView, Text, View, type ScrollViewInstance } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { ClosesKeyboardOnTap } from "./ClosesKeyboardOnTap";
import { chipColoursOf, noticeColoursOf, noticeIsAlert, type ChipTone, type NoticeTone } from "./colourRoles";
import { useTheme } from "./ThemeProvider";
import { radii, spacing, typeScale } from "./tokens";
import { FieldFocusContext, useKeyboardClearance } from "./useKeyboardClearance";
import { StandingNotice } from "./StandingNotice";
import { WayBack } from "./WayBack";

export const Screen = ({
  children,
  footer,
  wayBackDisabled = false,
  ref,
}: {
  readonly children?: ReactNode;
  readonly footer?: ReactNode;
  readonly wayBackDisabled?: boolean;
  readonly ref?: Ref<ScrollViewInstance>;
}) => {
  const { colours } = useTheme();
  const scroll = useRef<ScrollViewInstance>(null);
  useImperativeHandle<ScrollViewInstance | null, ScrollViewInstance | null>(ref, () => scroll.current);
  const { onFieldFocusChange, scrollProps } = useKeyboardClearance(scroll);
  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colours.ground }}>
      <WayBack disabled={wayBackDisabled} />
      <ScrollView
        ref={scroll}
        contentContainerStyle={{ flexGrow: 1 }}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        automaticallyAdjustKeyboardInsets
        {...scrollProps}
      >
        <ClosesKeyboardOnTap style={{ flexGrow: 1, padding: spacing.xxl, gap: spacing.lg }}>
          <StandingNotice />
          <FieldFocusContext value={onFieldFocusChange}>{children}</FieldFocusContext>
        </ClosesKeyboardOnTap>
      </ScrollView>
      {footer && <View style={{ paddingHorizontal: spacing.xxl, paddingBottom: spacing.xxl }}>{footer}</View>}
    </SafeAreaView>
  );
};

export const ScrollAnchor = (props: { readonly children: ReactNode; readonly onPlaced: (y: number) => void }) => (
  <View onLayout={({ nativeEvent }) => props.onPlaced(nativeEvent.layout.y)}>{props.children}</View>
);

type CardTone = "surface" | "fill" | "highlight" | "dangerTint";

const CARD_SHAPES = {
  card: { borderRadius: radii.card, padding: spacing.xl },
  tile: { borderRadius: radii.tile, paddingHorizontal: spacing.lg, paddingVertical: spacing.md },
} as const;

export const Card = (props: {
  readonly children: ReactNode;
  readonly tone?: CardTone;
  readonly shape?: keyof typeof CARD_SHAPES;
  readonly testID?: string;
}) => {
  const { colours } = useTheme();
  return (
    <View
      testID={props.testID}
      style={{
        ...CARD_SHAPES[props.shape ?? "card"],
        backgroundColor: colours[props.tone ?? "surface"],
        gap: spacing.md,
      }}
    >
      {props.children}
    </View>
  );
};

export const Chip = (props: {
  readonly label: string;
  readonly tone?: ChipTone;
  readonly align?: "start" | "center";
}) => {
  const { background, text } = chipColoursOf(useTheme(), props.tone ?? "neutral");
  return (
    <View
      style={{
        alignSelf: props.align === "center" ? "center" : "flex-start",
        backgroundColor: background,
        borderRadius: radii.pill,
        paddingHorizontal: spacing.md,
        paddingVertical: spacing.xs,
      }}
    >
      <Text style={[typeScale.caption, { color: text }]}>{props.label}</Text>
    </View>
  );
};

export const Notice = (props: { readonly message: string; readonly tone?: NoticeTone }) => {
  const tone = props.tone ?? "info";
  const { background, text } = noticeColoursOf(useTheme(), tone);
  return (
    <View style={{ backgroundColor: background, borderRadius: radii.tile, padding: spacing.lg }}>
      <Text accessibilityRole={noticeIsAlert(tone) ? "alert" : undefined} style={[typeScale.body, { color: text }]}>
        {props.message}
      </Text>
    </View>
  );
};
