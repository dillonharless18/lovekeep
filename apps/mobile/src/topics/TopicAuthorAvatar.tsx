import type { TopicView } from "@lovekeep/shared";
import { useHousehold } from "../session/SessionProvider";
import { Avatar } from "../ui/Avatar";
import { memberColourOf } from "../ui/core";
import { topicAuthor } from "./core";

export const TopicAuthorAvatar = ({ topic }: { readonly topic: TopicView }) => {
  const household = useHousehold();
  const author = topicAuthor(household, topic);
  return author ? <Avatar name={author.name} colour={memberColourOf(household, author.id)} /> : null;
};
