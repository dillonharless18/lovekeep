import type { FakeAudioUploads } from "../http/fake-audio-uploads";
import type { ServerDeps } from "../http/server";
import type { Reminders } from "../reminders/shell";

export type Composition = ServerDeps & {
  readonly reminders: Reminders;
  readonly fakeAudioUploads?: FakeAudioUploads;
};
