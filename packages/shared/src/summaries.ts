import { z } from "zod";
import { MemberId } from "./households";
import { LocalDate } from "./meeting-schedule";
import { visibleText } from "./visible-text";

const MAX_SPEAKER_LABEL_LENGTH = 40;
const MAX_SEGMENT_LENGTH = 10_000;
const MAX_SEGMENTS = 20_000;

export const SpeakerLabel = z.string().trim().min(1).max(MAX_SPEAKER_LABEL_LENGTH);
export type SpeakerLabel = z.infer<typeof SpeakerLabel>;

export const TranscriptSegment = z.strictObject({
  speaker: SpeakerLabel,
  text: z.string().trim().min(1).max(MAX_SEGMENT_LENGTH),
});
export type TranscriptSegment = z.infer<typeof TranscriptSegment>;

export const Transcript = z.strictObject({
  segments: z.array(TranscriptSegment).max(MAX_SEGMENTS).readonly(),
});
export type Transcript = z.infer<typeof Transcript>;

export const MAX_SUMMARY_ITEM_LENGTH = 500;
export const MAX_SUMMARY_ITEMS = 50;

const SummaryItemText = visibleText(MAX_SUMMARY_ITEM_LENGTH);
const summaryItems = <T extends z.ZodType>(item: T) => z.array(item).max(MAX_SUMMARY_ITEMS).readonly();

export const MemoryKind = z.enum(["fact", "preference", "intention", "concern"]);
export type MemoryKind = z.infer<typeof MemoryKind>;

export const ActionItemOwner = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("speaker"), speaker: SpeakerLabel }),
  z.strictObject({ kind: z.literal("member"), memberId: MemberId }),
]);
export type ActionItemOwner = z.infer<typeof ActionItemOwner>;

export const AnalyzedDecision = z.strictObject({ text: SummaryItemText });
export type AnalyzedDecision = z.infer<typeof AnalyzedDecision>;

export const AnalyzedActionItem = z.strictObject({
  text: SummaryItemText,
  owner: ActionItemOwner.nullable(),
  dueOn: LocalDate.nullable(),
});
export type AnalyzedActionItem = z.infer<typeof AnalyzedActionItem>;

export const AnalyzedMemory = z.strictObject({ text: SummaryItemText, kind: MemoryKind });
export type AnalyzedMemory = z.infer<typeof AnalyzedMemory>;

export const MeetingAnalysis = z.strictObject({
  decisions: summaryItems(AnalyzedDecision),
  actionItems: summaryItems(AnalyzedActionItem),
  memories: summaryItems(AnalyzedMemory),
});
export type MeetingAnalysis = z.infer<typeof MeetingAnalysis>;
