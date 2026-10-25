import { DEMO_COUPLE_ID } from "@huddle/shared";
import { api } from "../composition";
import { HomeScreen } from "../home/HomeScreen";

export default function Home() {
  return <HomeScreen api={api} coupleId={DEMO_COUPLE_ID} />;
}
