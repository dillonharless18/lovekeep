import { z } from "zod";
import { MemberId } from "./households";

export const TopicId = z.uuid().brand<"TopicId">();
export type TopicId = z.infer<typeof TopicId>;

// Long enough for a sentence or two: a Topic is a prompt to talk, not notes.
export const MAX_TOPIC_LENGTH = 280;
export const TopicText = z.string().trim().min(1).max(MAX_TOPIC_LENGTH);

// The most Topics a Household's Topic Inbox holds at once. It also bounds a
// reorder request.
export const MAX_OPEN_TOPICS = 100;

// A Private Topic is seen only by its author until the Meeting starts.
export const NewTopic = z.object({
  text: TopicText,
  private: z.boolean(),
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

// The Topics the viewer sees, in the order they want them.
export const TopicOrder = z.object({
  order: z
    .array(TopicId)
    .max(MAX_OPEN_TOPICS)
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
  // The Member who added it.
  author: MemberId,
});
export type TopicView = z.infer<typeof TopicView>;

// The Topic Inbox as the viewer sees it, in the Household's order. Other
// Members' Private Topics aren't in it.
export const TopicInbox = z.object({
  topics: z.array(TopicView).readonly(),
});
export type TopicInbox = z.infer<typeof TopicInbox>;

// A Topic in the export: what it says, whose it is, and when it was added.
export const ExportedTopic = TopicView.extend({ addedAt: z.iso.datetime() });
export type ExportedTopic = z.infer<typeof ExportedTopic>;

// The expected failures of each Topic operation, as the API reports them.
export type TopicErrors = {
  readonly list: "household-not-set-up";
  readonly add: "household-not-set-up" | "topic-inbox-full";
  // Only a Topic's author may change whether it's private. A Topic the viewer
  // can't see (gone, or another Member's Private Topic) is not found.
  readonly edit: "household-not-set-up" | "topic-not-found" | "not-topic-author";
  readonly remove: "household-not-set-up" | "topic-not-found";
  // The order doesn't name exactly the Topics the viewer sees now.
  readonly reorder: "household-not-set-up" | "order-out-of-date";
};
