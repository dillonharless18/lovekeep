import Svg, { Path, Rect } from "react-native-svg";
import { useTheme } from "./ThemeProvider";
import { sizes } from "./tokens";

export const ICON_NAMES = ["agenda", "toTalkAbout", "schedule", "importantDates", "pastMeetings", "actionItems"] as const;
export type IconName = (typeof ICON_NAMES)[number];

const SHAPES: Readonly<Record<IconName, { readonly path: string; readonly frame?: boolean }>> = {
  agenda: { path: "M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01" },
  toTalkAbout: { path: "M21 12a8 8 0 0 1-11.6 7.1L4 20l1-4.6A8 8 0 1 1 21 12z" },
  schedule: { path: "M3 10h18M8 3v4M16 3v4", frame: true },
  importantDates: { path: "M12 21s-7-4.5-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 11c0 5.5-7 10-7 10z" },
  pastMeetings: { path: "M3 12a9 9 0 1 0 2.6-6.4L3 8M3 3v5h5M12 7v5l3 2" },
  actionItems: { path: "M8 13l3 3 5-6", frame: true },
};

export const Icon = ({ name }: { readonly name: IconName }) => {
  const { colours } = useTheme();
  const { path, frame } = SHAPES[name];
  const stroke = { fill: "none", stroke: colours.ink, strokeWidth: sizes.iconStroke, strokeLinecap: "round" } as const;
  return (
    <Svg testID={`icon-${name}`} width={sizes.icon} height={sizes.icon} viewBox="0 0 24 24">
      {frame && <Rect x={3} y={5} width={18} height={16} rx={3} {...stroke} />}
      <Path d={path} {...stroke} />
    </Svg>
  );
};
