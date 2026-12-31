import type { ReactNode } from "react";
import { Text, View, type ViewStyle } from "react-native";
import { Button } from "./Button";
import { pressableOpacityOf } from "./core";
import { Chip } from "./Surfaces";
import { Tappable } from "./Tappable";
import { Text as ThemedText } from "./Text";
import { useTheme } from "./ThemeProvider";
import { MIN_TOUCH_TARGET, radii, sizes, spacing, typeScale } from "./tokens";

export const Tile = (props: { readonly label: string; readonly icon: ReactNode; readonly onPress: () => void }) => {
  const { colours } = useTheme();
  return (
    <Tappable
      accessibilityRole="button"
      accessibilityLabel={props.label}
      onPress={props.onPress}
      style={({ pressed }) => ({
        flex: 1,
        minHeight: sizes.tileMinHeight,
        backgroundColor: colours.surface,
        borderRadius: radii.tile,
        padding: sizes.tilePadding,
        gap: spacing.sm,
        justifyContent: "space-between",
        opacity: pressableOpacityOf({ pressed }),
      })}
    >
      <View importantForAccessibility="no-hide-descendants" accessibilityElementsHidden>
        {props.icon}
      </View>
      <Text style={[typeScale.bodyStrong, { color: colours.ink }]}>{props.label}</Text>
    </Tappable>
  );
};

export const Row = (props: {
  readonly children: ReactNode;
  readonly wrap?: boolean;
  readonly spread?: boolean;
}) => (
  <View
    style={{
      flexDirection: "row",
      alignItems: "center",
      flexWrap: props.wrap ? "wrap" : "nowrap",
      justifyContent: props.spread ? "space-between" : "flex-start",
      gap: spacing.sm,
    }}
  >
    {props.children}
  </View>
);

export type RowAction = { readonly label: string; readonly onPress: () => void };

const isShown = (action: RowAction | false): action is RowAction => action !== false;

export const RowActions = (props: {
  readonly context: string;
  readonly busy: boolean;
  readonly actions: readonly (RowAction | false)[];
}) => (
  <Row wrap>
    {props.actions.filter(isShown).map((action) => (
      <Button
        key={action.label}
        variant="secondary"
        label={action.label}
        context={props.context}
        disabled={props.busy}
        onPress={action.onPress}
      />
    ))}
  </Row>
);

export const TileRow = ({ children }: { readonly children: ReactNode }) => (
  <View style={{ flexDirection: "row", alignItems: "stretch", gap: spacing.md }}>{children}</View>
);

export const TileGrid = ({ children }: { readonly children: ReactNode }) => (
  <View style={{ gap: spacing.md }}>{children}</View>
);

export const Fill = ({ children }: { readonly children: ReactNode }) => <View style={{ flex: 1 }}>{children}</View>;

export const Stack = ({ children, gap = "md" }: { readonly children: ReactNode; readonly gap?: "sm" | "md" }) => (
  <View style={{ gap: spacing[gap], alignSelf: "stretch" }}>{children}</View>
);

export const CentredStage = ({ children }: { readonly children: ReactNode }) => (
  <View style={{ alignItems: "center", gap: spacing.md, paddingVertical: spacing.xxl }}>{children}</View>
);

type ListRowUse =
  | { readonly onPress: () => void; readonly actions?: undefined }
  | { readonly onPress?: undefined; readonly actions?: ReactNode };

type RowStatus = { readonly text: string; readonly flagged?: boolean };

type ListRowSpoken =
  | { readonly accessibilityLabel?: undefined; readonly status?: RowStatus }
  | { readonly accessibilityLabel: string; readonly status?: undefined };

export const ListRow = (
  props: ListRowUse & ListRowSpoken & {
    readonly title: string;
    readonly titleTestID?: string;
    readonly detail?: string;
    readonly leading?: ReactNode;
    readonly trailing?: ReactNode;
    readonly tone?: "surface" | "highlight";
  },
) => {
  const { colours } = useTheme();
  const style: ViewStyle = {
    minHeight: MIN_TOUCH_TARGET,
    justifyContent: "center",
    gap: spacing.md,
    backgroundColor: colours[props.tone ?? "surface"],
    borderRadius: radii.tile,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
  };
  const content = (
    <View style={{ flexDirection: "row", alignItems: "center", gap: spacing.md }}>
      {props.leading}
      <View style={{ flex: 1 }}>
        <Text testID={props.titleTestID} style={[typeScale.body, { color: colours.ink }]}>
          {props.title}
        </Text>
        {props.detail && (
          <ThemedText variant="small" tone="muted">
            {props.detail}
          </ThemedText>
        )}
        {props.status &&
          (props.status.flagged ? (
            <Chip label={props.status.text} />
          ) : (
            <ThemedText variant="small" tone="muted">
              {props.status.text}
            </ThemedText>
          ))}
      </View>
      {props.trailing}
    </View>
  );
  return props.onPress ? (
    <Tappable accessibilityRole="button" accessibilityLabel={props.accessibilityLabel} onPress={props.onPress} style={style}>
      {content}
    </Tappable>
  ) : (
    <View style={style}>
      {content}
      {props.actions}
    </View>
  );
};
