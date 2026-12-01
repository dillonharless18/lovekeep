import { err } from "@kin/shared";
import type { MeetingAnalyzer } from "./ports";

export const unavailableMeetingAnalyzer: MeetingAnalyzer = {
  analyze: async () => err("analysis-failed"),
};
