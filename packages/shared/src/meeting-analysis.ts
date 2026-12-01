import { z } from "zod";
import { MemberId } from "./households";
import { LocalDate } from "./meeting-schedule";
import { SpeakerLabel } from "./transcript";
import { visibleText } from "./visible-text";

export const MAX_ANALYSIS_ITEM_LENGTH = 500;
export const MAX_ANALYSIS_ITEMS = 50;

const AnalysisItemText = visibleText(MAX_ANALYSIS_ITEM_LENGTH);
const analysisItems = <T extends z.ZodType>(item: T) => z.array(item).max(MAX_ANALYSIS_ITEMS).readonly();

export const MemoryKind = z.enum(["fact", "preference", "intention", "concern"]);
export type MemoryKind = z.infer<typeof MemoryKind>;

export const ActionItemOwner = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("speaker"), speaker: SpeakerLabel }),
  z.strictObject({ kind: z.literal("member"), memberId: MemberId }),
]);
export type ActionItemOwner = z.infer<typeof ActionItemOwner>;

export const AnalyzedDecision = z.strictObject({ text: AnalysisItemText });
export type AnalyzedDecision = z.infer<typeof AnalyzedDecision>;

export const AnalyzedActionItem = z.strictObject({
  text: AnalysisItemText,
  owner: ActionItemOwner.nullable(),
  dueOn: LocalDate.nullable(),
});
export type AnalyzedActionItem = z.infer<typeof AnalyzedActionItem>;

export const AnalyzedMemory = z.strictObject({ text: AnalysisItemText, kind: MemoryKind });
export type AnalyzedMemory = z.infer<typeof AnalyzedMemory>;

export const MeetingAnalysis = z.strictObject({
  decisions: analysisItems(AnalyzedDecision),
  actionItems: analysisItems(AnalyzedActionItem),
  memories: analysisItems(AnalyzedMemory),
});
export type MeetingAnalysis = z.infer<typeof MeetingAnalysis>;
