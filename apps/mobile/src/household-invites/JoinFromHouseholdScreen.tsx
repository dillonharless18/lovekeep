import { router } from "expo-router";
import { Screen } from "../ui/Surfaces";
import { JoinScreen } from "./JoinScreen";
import { useJoining } from "./useJoining";

const openHome = () => router.dismissTo("/");

export const JoinFromHouseholdScreen = () => {
  const joining = useJoining({ kind: "enter-code" }, openHome);
  const { shown } = joining;
  if (shown.kind === "checking" || shown.kind === "set-up") return <Screen />;
  return <JoinScreen shown={shown} joining={joining} onOpenYourData={() => router.push("/your-data")} />;
};
