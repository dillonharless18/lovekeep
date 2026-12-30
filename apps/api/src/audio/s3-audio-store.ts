import {
  CopyObjectCommand,
  DeleteObjectCommand,
  GetObjectCommand,
  HeadObjectCommand,
  paginateListObjectsV2,
  PutObjectCommand,
  S3Client,
  type ListObjectsV2CommandInput,
  type ListObjectsV2CommandOutput,
  type S3ClientConfig,
} from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { HouseholdId } from "@lovekeep/shared";
import { randomUUID } from "node:crypto";
import { setTimeout as pause } from "node:timers/promises";
import type { Clock } from "../clock/ports";
import { audioHeldAmong, audioNamed, keptNameOf, uploadNameOf, type NamedAudio } from "./audio-names";
import { assertFitSlotExpiry, isUpToLastOf, type HeldAudio } from "./meeting-audio";
import type { AudioStore, SlotAudio, StoredAudio, UploadSlot } from "./ports";
import { failedWriteOf, isMissing, withoutIds } from "./s3-answers";

export type S3AudioStoreConfig = Pick<S3ClientConfig, "credentials" | "requestHandler"> & {
  readonly region: string;
  readonly bucket: string;
  readonly keyPrefix: string;
};

const HOUSEHOLD_MARKER = "household";
const OPENING = "opening";
const WRITE_ATTEMPTS = 3;
const WRITE_RETRY_MS = 200;
const A_SECOND = 1_000;

const lifetimeOf = (expiresAt: Date, now: Date) => {
  const signingDate = new Date(Math.floor(now.getTime() / A_SECOND) * A_SECOND);
  return { signingDate, expiresIn: Math.max(1, Math.floor((expiresAt.getTime() - signingDate.getTime()) / A_SECOND)) };
};

export const makeS3AudioStore = (config: S3AudioStoreConfig, clock: Clock): AudioStore => {
  const { bucket: Bucket, keyPrefix, ...connection } = config;
  // By default the SDK signs a checksum into every upload, and an upload URL is signed before there is a recording to match it:
  // https://github.com/aws/aws-sdk-js-v3/issues/6810
  const client = new S3Client({ ...connection, requestChecksumCalculation: "WHEN_REQUIRED" });

  const allAudio = `${keyPrefix}/`;
  const householdPrefix = (householdId: HouseholdId) => `${allAudio}${householdId}/`;
  const markerOf = (householdId: HouseholdId) => `${householdPrefix(householdId)}${HOUSEHOLD_MARKER}`;
  const keptOf = (audio: SlotAudio) => `${householdPrefix(audio.householdId)}${keptNameOf(audio)}`;
  const uploadOf = (audio: SlotAudio) => `${householdPrefix(audio.householdId)}${uploadNameOf(audio)}`;

  const asking = async <Answer>(work: () => Promise<Answer>): Promise<Answer> => {
    try {
      return await work();
    } catch (error) {
      throw withoutIds(error);
    }
  };

  const orIfMissing = async <Answer>(work: () => Promise<Answer>): Promise<Answer | undefined> => {
    try {
      return await work();
    } catch (error) {
      if (isMissing(error)) return undefined;
      throw withoutIds(error);
    }
  };

  const storedAt = async (Key: string): Promise<(StoredAudio & { readonly opening: string | undefined }) | undefined> => {
    const head = await orIfMissing(() => client.send(new HeadObjectCommand({ Bucket, Key })));
    if (!head) return undefined;
    if (head.ContentLength === undefined) throw new Error("S3 answered without a size");
    return { sizeBytes: head.ContentLength, opening: head.Metadata?.[OPENING] };
  };

  const deleteObject = (Key: string) => orIfMissing(() => client.send(new DeleteObjectCommand({ Bucket, Key })));

  const openingOf = async (householdId: HouseholdId) => (await storedAt(markerOf(householdId)))?.opening;

  const isOfCurrentOpening = async ({ householdId }: SlotAudio, { opening }: { readonly opening: string | undefined }) =>
    opening !== undefined && opening === (await openingOf(householdId));

  const pagesOf = (listing: Omit<ListObjectsV2CommandInput, "Bucket">) =>
    asking(async () => {
      const pages: ListObjectsV2CommandOutput[] = [];
      for await (const page of paginateListObjectsV2({ client }, { Bucket, ...listing })) pages.push(page);
      return pages;
    });

  const objectsOf = async (householdId: HouseholdId): Promise<readonly NamedAudio[]> => {
    const Prefix = householdPrefix(householdId);
    const pages = await pagesOf({ Prefix });
    return pages.flatMap(({ Contents = [] }) =>
      Contents.map(({ Key, LastModified }) => {
        if (!Key || !LastModified) throw new Error("S3 listed an object without its name or when it was written");
        return { name: Key.slice(Prefix.length), writtenAt: LastModified };
      }),
    );
  };

  const deleteAudio = async (householdId: HouseholdId, isOver: (held: HeldAudio) => boolean) => {
    for (const { name } of await objectsOf(householdId)) {
      const held = audioNamed(name);
      if (held && isOver(held)) await deleteObject(`${householdPrefix(householdId)}${name}`);
    }
  };

  const writeOnce = async (write: () => Promise<unknown>, attemptsLeft = WRITE_ATTEMPTS): Promise<"written" | "not-written"> => {
    try {
      await write();
      return "written";
    } catch (error) {
      const failed = failedWriteOf(error);
      if (failed === "failed" || (failed === "try-again" && attemptsLeft === 1)) throw withoutIds(error);
      if (failed === "not-written") return failed;
      await pause(WRITE_RETRY_MS);
      return writeOnce(write, attemptsLeft - 1);
    }
  };

  const copyToKept = (audio: SlotAudio) =>
    writeOnce(() =>
      client.send(
        new CopyObjectCommand({
          Bucket,
          Key: keptOf(audio),
          CopySource: encodeURI(`${Bucket}/${uploadOf(audio)}`),
          IfNoneMatch: "*",
          // Copying annotations, S3's default, needs two more permissions than the app's role has:
          // https://docs.aws.amazon.com/AmazonS3/latest/API/API_CopyObject.html
          AnnotationDirective: "EXCLUDE",
        }),
      ),
    );

  const openingFor = async (householdId: HouseholdId, attemptsLeft = WRITE_ATTEMPTS): Promise<string> => {
    const opening = randomUUID();
    const marking = { Bucket, Key: markerOf(householdId), Body: new Uint8Array(), Metadata: { [OPENING]: opening }, IfNoneMatch: "*" };
    if ((await writeOnce(() => client.send(new PutObjectCommand(marking)))) === "written") return opening;
    const standing = await openingOf(householdId);
    if (standing) return standing;
    if (attemptsLeft === 1) throw new Error("The Household's marker kept being deleted");
    return openingFor(householdId, attemptsLeft - 1);
  };

  const signed = (command: GetObjectCommand | PutObjectCommand, expiresAt: Date, headers: UploadSlot["headers"] = {}) =>
    asking(() =>
      getSignedUrl(client, command, { ...lifetimeOf(expiresAt, clock.now()), unhoistableHeaders: new Set(Object.keys(headers)) }),
    );

  return {
    uploadSlotFor: async (audio, expiresAt) => {
      assertFitSlotExpiry(expiresAt, clock.now());
      const opening = await openingFor(audio.householdId);
      const headers = { [`x-amz-meta-${OPENING}`]: opening };
      const url = await signed(new PutObjectCommand({ Bucket, Key: uploadOf(audio), Metadata: { [OPENING]: opening } }), expiresAt, headers);
      return { url, method: "PUT", headers, expiresAt };
    },

    inspect: async (audio) => {
      const upload = await storedAt(uploadOf(audio));
      return upload && (await isOfCurrentOpening(audio, upload)) ? { sizeBytes: upload.sizeBytes } : undefined;
    },

    keep: async (audio) => {
      const copy = await copyToKept(audio);
      const kept = await storedAt(keptOf(audio));
      if (!kept) return undefined;
      const isDeletedMeanwhile = !(await isOfCurrentOpening(audio, kept));
      if (isDeletedMeanwhile) await deleteObject(keptOf(audio));
      if (isDeletedMeanwhile || copy === "written") await deleteObject(uploadOf(audio));
      return isDeletedMeanwhile ? undefined : { sizeBytes: kept.sizeBytes };
    },

    get: async (audio) => {
      const answer = await orIfMissing(() => client.send(new GetObjectCommand({ Bucket, Key: keptOf(audio) })));
      if (!answer) return undefined;
      const { Body } = answer;
      if (!Body) throw new Error("S3 answered without a body");
      return new Uint8Array(await asking(() => Body.transformToByteArray()));
    },

    readSlotFor: async (audio, expiresAt) => {
      assertFitSlotExpiry(expiresAt, clock.now());
      const kept = await storedAt(keptOf(audio));
      if (!kept) return undefined;
      const url = await signed(new GetObjectCommand({ Bucket, Key: keptOf(audio) }), expiresAt);
      return { url, sizeBytes: kept.sizeBytes, expiresAt };
    },

    clearUploads: (householdId, lastSlots) =>
      deleteAudio(householdId, (held) => !held.isKept && isUpToLastOf(lastSlots, held)),

    deleteEarlier: ({ householdId, meetingId, slotNumber }) =>
      deleteAudio(householdId, (held) => held.meetingId === meetingId && held.slotNumber < slotNumber),

    delete: ({ householdId, meetingId }) => deleteAudio(householdId, (held) => held.meetingId === meetingId),

    deleteFor: async (householdId) => {
      await deleteObject(markerOf(householdId));
      for (const { name } of await objectsOf(householdId)) await deleteObject(`${householdPrefix(householdId)}${name}`);
    },

    householdsHoldingAudio: async () => {
      const pages = await pagesOf({ Prefix: allAudio, Delimiter: "/" });
      return pages.flatMap(({ CommonPrefixes = [] }) =>
        CommonPrefixes.flatMap(({ Prefix = "" }) => HouseholdId.safeParse(Prefix.slice(allAudio.length, -1)).data ?? []),
      );
    },

    audioHeldFor: async (householdId) => {
      const objects = await objectsOf(householdId);
      const marker = objects.find(({ name }) => name === HOUSEHOLD_MARKER);
      const openedAt = (marker ?? objects[0])?.writtenAt;
      return openedAt && audioHeldAmong(objects.filter((object) => object !== marker), openedAt);
    },
  };
};
