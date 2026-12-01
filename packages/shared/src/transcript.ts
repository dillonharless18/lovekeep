import { z } from "zod";
import { MAX_AUDIO_BYTES, RECORDING_BITS_PER_SECOND } from "./meetings";
import { visibleText } from "./visible-text";

const MAX_SPEAKER_LABEL_LENGTH = 40;
export const MAX_SEGMENT_LENGTH = 10_000;
const MAX_SEGMENTS = 20_000;

const LONGEST_RECORDING_SECONDS = (MAX_AUDIO_BYTES * 8) / RECORDING_BITS_PER_SECOND;
const MOST_CHARACTERS_SPOKEN_PER_SECOND = 25;
export const MAX_TRANSCRIPT_LENGTH = Math.ceil(LONGEST_RECORDING_SECONDS * MOST_CHARACTERS_SPOKEN_PER_SECOND);

export const SpeakerLabel = visibleText(MAX_SPEAKER_LABEL_LENGTH);
export type SpeakerLabel = z.infer<typeof SpeakerLabel>;

export const TranscriptSegment = z.strictObject({
  speaker: SpeakerLabel,
  text: visibleText(MAX_SEGMENT_LENGTH),
});
export type TranscriptSegment = z.infer<typeof TranscriptSegment>;

const lengthOf = (segments: readonly TranscriptSegment[]) =>
  segments.reduce((total, { speaker, text }) => total + speaker.length + text.length, 0);

export const Transcript = z.strictObject({
  segments: z
    .array(TranscriptSegment)
    .max(MAX_SEGMENTS)
    .readonly()
    .refine((segments) => lengthOf(segments) <= MAX_TRANSCRIPT_LENGTH, "no longer than the longest recording"),
});
export type Transcript = z.infer<typeof Transcript>;
