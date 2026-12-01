import {
  BricolageGrotesque_600SemiBold,
  BricolageGrotesque_700Bold,
} from "@expo-google-fonts/bricolage-grotesque";
import { DMSans_400Regular, DMSans_500Medium, DMSans_600SemiBold } from "@expo-google-fonts/dm-sans";
import { useFonts } from "expo-font";
import { fonts } from "./tokens";

const FONT_FILES = {
  [fonts.headingSemiBold]: BricolageGrotesque_600SemiBold,
  [fonts.headingBold]: BricolageGrotesque_700Bold,
  [fonts.body]: DMSans_400Regular,
  [fonts.bodyMedium]: DMSans_500Medium,
  [fonts.bodySemiBold]: DMSans_600SemiBold,
};

export const useFontsSettled = (): boolean => {
  const [loaded, error] = useFonts(FONT_FILES);
  return loaded || error !== null;
};
