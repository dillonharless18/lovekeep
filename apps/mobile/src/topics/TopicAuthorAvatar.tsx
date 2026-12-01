import type { TopicView } from "@kin/shared";
import { useHousehold } from "../session/SessionProvider";
import { Avatar } from "../ui/Avatar";
import { topicAuthor } from "./core";

export const TopicAuthorAvatar = ({ topic }: { readonly topic: TopicView }) => {
  const author = topicAuthor(useHousehold(), topic);
  return author ? <Avatar name={author.name} colour={author.colour} /> : null;
};
