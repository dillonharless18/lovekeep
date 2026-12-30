import { z } from "zod";
import { MemberId } from "./households";
import { visibleText } from "./visible-text";

export const TopicId = z.uuid().brand<"TopicId">();
export type TopicId = z.infer<typeof TopicId>;

export const MAX_TOPIC_LENGTH = 280;
export const TopicText = visibleText(MAX_TOPIC_LENGTH);

export const MAX_OPEN_TOPICS = 100;
// A Consent can reveal more Topics than MAX_OPEN_TOPICS at once, so an order must fit every Topic a Household can hold.
export const MAX_HOUSEHOLD_TOPICS = 1000;

export const NewTopic = z.object({
  text: TopicText,
  private: z.boolean(),
  author: MemberId.optional(),
});
export type NewTopic = z.infer<typeof NewTopic>;

export const TopicChanges = z
  .object({
    text: TopicText.optional(),
    private: z.boolean().optional(),
  })
  .refine(({ text, private: isPrivate }) => text !== undefined || isPrivate !== undefined, {
    message: "A change names the text, the private flag or both",
  });
export type TopicChanges = z.infer<typeof TopicChanges>;

export const TopicOrder = z.object({
  order: z
    .array(TopicId)
    .max(MAX_HOUSEHOLD_TOPICS)
    .readonly()
    .refine((order) => new Set(order).size === order.length, {
      message: "Each Topic appears once",
    }),
});
export type TopicOrder = z.infer<typeof TopicOrder>;

export const TopicView = z.object({
  id: TopicId,
  text: z.string(),
  private: z.boolean(),
  author: MemberId,
});
export type TopicView = z.infer<typeof TopicView>;

export const TopicInbox = z.object({
  topics: z.array(TopicView).readonly(),
});
export type TopicInbox = z.infer<typeof TopicInbox>;

export const ExportedTopic = TopicView.extend({ addedAt: z.iso.datetime() });
export type ExportedTopic = z.infer<typeof ExportedTopic>;

export type TopicErrors = {
  readonly list: "household-not-set-up";
  readonly add:
    | "household-not-set-up"
    | "member-not-in-household"
    | "not-topic-author"
    | "topic-inbox-full";
  readonly edit: "household-not-set-up" | "topic-not-found" | "not-topic-author";
  readonly remove: "household-not-set-up" | "topic-not-found";
  readonly reorder: "household-not-set-up" | "order-out-of-date";
};
