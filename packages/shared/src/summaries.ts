import { z } from "zod";
import { AnalyzedActionItem, AnalyzedDecision, AnalyzedMemory } from "./meeting-analysis";

export const DecisionId = z.uuid().brand<"DecisionId">();
export type DecisionId = z.infer<typeof DecisionId>;
export const ActionItemId = z.uuid().brand<"ActionItemId">();
export type ActionItemId = z.infer<typeof ActionItemId>;
export const MemoryId = z.uuid().brand<"MemoryId">();
export type MemoryId = z.infer<typeof MemoryId>;

export const DecisionView = AnalyzedDecision.extend({ id: DecisionId });
export type DecisionView = z.infer<typeof DecisionView>;
export const ActionItemView = AnalyzedActionItem.extend({ id: ActionItemId });
export type ActionItemView = z.infer<typeof ActionItemView>;
export const MemoryView = AnalyzedMemory.extend({ id: MemoryId });
export type MemoryView = z.infer<typeof MemoryView>;
