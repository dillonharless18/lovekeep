import { createContext, useContext, type ReactNode } from "react";
import { useColorScheme } from "react-native";
import { themeFor } from "./core";
import { themes, type Theme, type ThemeScheme } from "./tokens";

const ThemeContext = createContext<Theme>(themes.light);

export const ThemeProvider = (props: { readonly children: ReactNode; readonly scheme?: ThemeScheme }) => {
  const systemScheme = useColorScheme();
  return <ThemeContext.Provider value={themeFor(props.scheme ?? systemScheme)}>{props.children}</ThemeContext.Provider>;
};

export const useTheme = (): Theme => useContext(ThemeContext);
