import { createContext, useContext, type ReactNode } from "react";
import { useColorScheme } from "react-native";
import { themeFor } from "./core";
import { themes, type Theme } from "./tokens";

const ThemeContext = createContext<Theme>(themes.light);

export const ThemeProvider = ({ children }: { readonly children: ReactNode }) => (
  <ThemeContext.Provider value={themeFor(useColorScheme())}>{children}</ThemeContext.Provider>
);

export const useTheme = (): Theme => useContext(ThemeContext);
