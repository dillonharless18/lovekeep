import Constants from "expo-constants";
import { makeHttpHuddleApi } from "./api/http-huddle-api";

// In development the API runs on the same computer as the Expo dev server,
// so reuse the address the phone already reached that server on.
const devServerHost = Constants.expoConfig?.hostUri?.split(":")[0];
const apiUrl =
  process.env.EXPO_PUBLIC_API_URL ??
  `http://${devServerHost ?? "localhost"}:3000`;

export const api = makeHttpHuddleApi(apiUrl);
