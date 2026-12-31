import { router } from "expo-router";
import { wayBackFrom } from "./core";

export const leaveScreen = (navigation: { readonly canGoBack: () => boolean; readonly goBack: () => void }) => {
  switch (wayBackFrom({ canGoBack: navigation.canGoBack() }).kind) {
    case "back":
      return navigation.goBack();
    case "home":
      return router.replace("/");
  }
};
