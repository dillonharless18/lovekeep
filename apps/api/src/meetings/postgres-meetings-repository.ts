import { ConsentView, err, HouseholdId, MeetingId, MeetingStatus, MemberId, ok, PhoneId, ProcessingFailureReason } from "@lovekeep/shared";
import type { ExpressionBuilder, Kysely, Selectable, Transaction } from "kysely";
import type { Database } from "../postgres/database";
import { isUniqueViolation } from "../postgres/errors";
import { awaitsRecording, holdsUploadSlot, revealWithConsent, toConsentView, unclaimedUploadCutoff, uploadsStopDelayingCutoff, type Consent, type Meeting, type Reveal } from "./core";
import type { MeetingPhone } from "./held-on";
import type { MeetingsRepository } from "./ports";

const isAnotherInProgress = (error: unknown) => isUniqueViolation(error, "meetings_one_in_progress_key");

const rowAwaitsRecording = (eb: ExpressionBuilder<Database, "meetings">) =>
  eb.or([eb("status", "=", "in-progress"), eb.and([eb("status", "=", "ended"), eb("consent", "is not", null), eb("recording_discarded", "=", false)])]);

const rowHoldsUploadSlot = (slotNumber: number) => (eb: ExpressionBuilder<Database, "meetings">) =>
  eb.and([rowAwaitsRecording(eb), eb("upload_slot_number", "=", slotNumber)]);

const unlessAnotherIsIn =
  (householdId: HouseholdId, meetingId: MeetingId, barredBy: readonly MeetingStatus[]) =>
  (eb: ExpressionBuilder<Database, "meetings">) =>
    barredBy.length === 0
      ? eb.lit(true)
      : eb.not(
          eb.exists(
            eb
              .selectFrom("meetings as other")
              .select("other.id")
              .where("other.household_id", "=", householdId)
              .where("other.id", "!=", meetingId)
              .where("other.status", "in", barredBy),
          ),
        );

const startersPhone = (startersPhoneId: PhoneId | undefined) => (eb: ExpressionBuilder<Database, "meetings">) =>
  startersPhoneId
    ? eb
        .case()
        .when("started_by", "is not", null)
        .then(eb.fn.coalesce("started_on_phone", eb.cast<string>(eb.val(startersPhoneId), "uuid")))
        .else(eb.ref("started_on_phone"))
        .end()
    : eb.ref("started_on_phone");

const holdingHousehold = <Written>(
  db: Kysely<Database>,
  householdId: HouseholdId,
  write: (transaction: Transaction<Database>) => Promise<Written>,
) =>
  db.transaction().execute(async (transaction) => {
    await transaction.selectFrom("households").select("id").where("id", "=", householdId).forNoKeyUpdate().execute();
    return write(transaction);
  });

const insertReveal = (db: Kysely<Database>, householdId: HouseholdId, meetingId: MeetingId, { memberId, givenAt }: Reveal) =>
  db
    .insertInto("meeting_reveals")
    .columns(["meeting_id", "household_id", "member_id", "given_at"])
    .expression((eb) =>
      eb
        .selectFrom("meetings")
        .select((select) => [
          "id",
          "household_id",
          select.cast<string>(select.val(memberId), "uuid").as("member_id"),
          select.val(givenAt).as("given_at"),
        ])
        .where("household_id", "=", householdId)
        .where("id", "=", meetingId)
        .where("status", "=", "in-progress"),
    )
    .onConflict((conflict) =>
      conflict
        .columns(["meeting_id", "member_id"])
        .doUpdateSet((eb) => ({ given_at: eb.fn("greatest", [eb.ref("meeting_reveals.given_at"), eb.ref("excluded.given_at")]) })),
    )
    .execute();

const toConsent = (stored: object): Consent => {
  const view = ConsentView.parse(stored);
  return { ...view, givenAt: new Date(view.givenAt) };
};

const toStartedOn = (memberId: string, phoneId: string | null): MeetingPhone => ({
  memberId: MemberId.parse(memberId),
  ...(phoneId === null ? {} : { phoneId: PhoneId.parse(phoneId) }),
});

type MeetingRow = Selectable<Database["meetings"]>;

const statusOf = (row: MeetingRow): MeetingStatus => {
  const status = MeetingStatus.safeParse(row.status);
  if (!status.success) throw new Error(`Unknown Meeting status: ${row.status}`);
  return status.data;
};

const starterAndConsentOf = (row: MeetingRow): Pick<Meeting, "startedOn" | "consent"> => ({
  ...(row.started_by ? { startedOn: toStartedOn(row.started_by, row.started_on_phone) } : {}),
  ...(row.consent ? { consent: toConsent(row.consent) } : {}),
});

const recordingOf = (
  row: MeetingRow,
): Pick<Meeting, "uploadSlotUntil" | "uploadSlotNumber" | "uploadRecordingNumber" | "recordingDiscarded"> => ({
  ...(row.upload_slot_until === null ? {} : { uploadSlotUntil: row.upload_slot_until }),
  ...(row.upload_slot_number === 0 ? {} : { uploadSlotNumber: row.upload_slot_number }),
  ...(row.upload_recording_number === null ? {} : { uploadRecordingNumber: row.upload_recording_number }),
  ...(row.recording_discarded ? { recordingDiscarded: true } : {}),
});

const processingOf = (row: MeetingRow): Pick<Meeting, "failureReason" | "processingLeaseUntil" | "processingAttempts"> => ({
  ...(row.failure_reason === null ? {} : { failureReason: ProcessingFailureReason.parse(row.failure_reason) }),
  ...(row.processing_lease_until === null ? {} : { processingLeaseUntil: row.processing_lease_until }),
  ...(row.processing_attempts === 0 ? {} : { processingAttempts: row.processing_attempts }),
});

const toMeeting = (row: MeetingRow): Meeting => {
  const status = statusOf(row);
  return {
    id: MeetingId.parse(row.id),
    householdId: HouseholdId.parse(row.household_id),
    status,
    startedAt: row.started_at,
    ...starterAndConsentOf(row),
    ...recordingOf(row),
    ...processingOf(row),
  };
};

export const makePostgresMeetingsRepository = (db: Kysely<Database>): MeetingsRepository => ({
  inProgressFor: async (householdId) => {
    const row = await db
      .selectFrom("meetings")
      .selectAll()
      .where("household_id", "=", householdId)
      .where("status", "=", "in-progress")
      .executeTakeFirst();
    return row ? toMeeting(row) : undefined;
  },

  latestFor: async (householdId) => {
    const row = await db
      .selectFrom("meetings")
      .selectAll()
      .where("household_id", "=", householdId)
      .orderBy("started_at", "desc")
      .limit(1)
      .executeTakeFirst();
    return row ? toMeeting(row) : undefined;
  },

  latestRevealsFor: async (householdId) => {
    const rows = await db
      .selectFrom("meeting_reveals")
      .select((eb) => ["member_id", eb.fn.max("given_at").as("given_at")])
      .where("household_id", "=", householdId)
      .groupBy("member_id")
      .orderBy("member_id")
      .execute();
    return rows.map(({ member_id, given_at }) => ({ memberId: MemberId.parse(member_id), givenAt: given_at }));
  },

  add: async (meeting) => {
    try {
      await db
        .insertInto("meetings")
        .values({
          id: meeting.id,
          household_id: meeting.householdId,
          status: meeting.status,
          started_at: meeting.startedAt,
          started_by: meeting.startedOn?.memberId ?? null,
          started_on_phone: meeting.startedOn?.phoneId ?? null,
        })
        .execute();
      return ok(undefined);
    } catch (error) {
      if (isAnotherInProgress(error)) return err("meeting-in-progress");
      throw error;
    }
  },

  find: async (householdId, meetingId) => {
    const row = await db
      .selectFrom("meetings")
      .selectAll()
      .where("household_id", "=", householdId)
      .where("id", "=", meetingId)
      .executeTakeFirst();
    return row ? toMeeting(row) : undefined;
  },

  addConsent: async (householdId, meetingId, consent, startersPhoneId) => {
    const added = await db.transaction().execute(async (transaction) => {
      const updated = await transaction
        .updateTable("meetings")
        .set({
          consent: JSON.stringify(toConsentView(consent)),
          started_on_phone: startersPhone(startersPhoneId),
        })
        .where("household_id", "=", householdId)
        .where("id", "=", meetingId)
        .where("status", "=", "in-progress")
        .where("consent", "is", null)
        .executeTakeFirst();
      if (updated.numUpdatedRows === 0n) return false;
      await insertReveal(transaction, householdId, meetingId, revealWithConsent(consent));
      return true;
    });
    if (added) return ok(undefined);
    const stored = await db
      .selectFrom("meetings")
      .select(["consent"])
      .where("household_id", "=", householdId)
      .where("id", "=", meetingId)
      .executeTakeFirst();
    if (!stored) throw new Error("Consent recorded for a Meeting that isn't stored");
    return err(stored.consent ? "consent-already-recorded" : "meeting-not-in-progress");
  },

  addReveal: async (householdId, meetingId, reveal) => {
    const [stored] = await insertReveal(db, householdId, meetingId, reveal);
    return (stored?.numInsertedOrUpdatedRows ?? 0n) > 0n ? ok(undefined) : err("meeting-not-in-progress");
  },

  changeUploadSlot: async (householdId, meetingId, { heldNumber, until, recordingNumber, startersPhoneId }) => {
    const updated = await db
      .updateTable("meetings")
      .set({
        upload_slot_until: until ?? null,
        upload_slot_number: heldNumber + 1,
        upload_recording_number: recordingNumber,
        started_on_phone: startersPhone(startersPhoneId),
      })
      .where("household_id", "=", householdId)
      .where("id", "=", meetingId)
      .where(rowHoldsUploadSlot(heldNumber))
      .executeTakeFirst();
    return updated.numUpdatedRows > 0n ? ok(undefined) : err("upload-slot-changed");
  },

  discardRecording: async (householdId, meetingId, heldNumber) => {
    const updated = await db
      .updateTable("meetings")
      .set({ status: "ended", recording_discarded: true, upload_slot_until: null, upload_slot_number: heldNumber + 1, started_on_phone: null })
      .where("household_id", "=", householdId)
      .where("id", "=", meetingId)
      .where(rowHoldsUploadSlot(heldNumber))
      .executeTakeFirst();
    return updated.numUpdatedRows > 0n ? ok(undefined) : err("upload-slot-changed");
  },

  end: async (householdId, meetingId, now, unusedSlot) => {
    const updated = await db
      .updateTable("meetings")
      .set({ status: "ended" })
      .where("household_id", "=", householdId)
      .where("id", "=", meetingId)
      .where("status", "=", "in-progress")
      .where((eb) =>
        eb.or([
          eb("upload_slot_until", "is", null),
          eb("upload_slot_until", "<=", now),
          eb("started_at", "<=", uploadsStopDelayingCutoff(now)),
          ...(unusedSlot === undefined ? [] : [eb("upload_slot_number", "=", unusedSlot)]),
        ]),
      )
      .executeTakeFirst();
    return updated.numUpdatedRows > 0n ? ok(undefined) : err("not-endable");
  },

  markUploaded: async (householdId, meetingId, slotNumber, barredBy) =>
    holdingHousehold(db, householdId, async (transaction) => {
      const updated = await transaction
        .updateTable("meetings")
        .set({ status: "uploaded", upload_slot_until: null, started_on_phone: null })
        .where("household_id", "=", householdId)
        .where("id", "=", meetingId)
        .where(rowHoldsUploadSlot(slotNumber))
        .where(unlessAnotherIsIn(householdId, meetingId, barredBy))
        .executeTakeFirst();
      if (updated.numUpdatedRows > 0n) return ok(undefined);
      const stored = await makePostgresMeetingsRepository(transaction).find(householdId, meetingId);
      if (!stored) throw new Error("Upload confirmed for a Meeting that isn't stored");
      if (!awaitsRecording(stored)) return err("meeting-not-in-progress");
      return err(holdsUploadSlot(stored, slotNumber) ? "no-entitlement" : "upload-slot-changed");
    }),

  startProcessing: async (householdId, meetingId, lease) => {
    const updated = await db
      .updateTable("meetings")
      .set((eb) => ({
        status: "processing",
        processing_lease_until: lease.until,
        processing_attempts: eb("processing_attempts", "+", 1),
      }))
      .where("household_id", "=", householdId)
      .where("id", "=", meetingId)
      .where((eb) =>
        eb.or([
          eb("status", "=", "uploaded"),
          eb.and([
            eb("status", "=", "processing"),
            eb.or([eb("processing_lease_until", "is", null), eb("processing_lease_until", "<=", lease.now)]),
          ]),
        ]),
      )
      .executeTakeFirst();
    return updated.numUpdatedRows > 0n ? ok(undefined) : err("not-awaiting-processing");
  },

  endProcessing: async (householdId, meetingId, lease, end) => {
    const updated = await db
      .updateTable("meetings")
      .set({
        status: end.status,
        failure_reason: end.status === "failed" ? end.reason : null,
        processing_lease_until: null,
      })
      .where("household_id", "=", householdId)
      .where("id", "=", meetingId)
      .where("status", "=", "processing")
      .where("processing_lease_until", "=", lease.until)
      .executeTakeFirst();
    return updated.numUpdatedRows > 0n ? ok(undefined) : err("not-processing");
  },

  retryProcessing: async (householdId, meetingId, barredBy) =>
    holdingHousehold(db, householdId, async (transaction) => {
      const updated = await transaction
        .updateTable("meetings")
        .set({ status: "uploaded", failure_reason: null })
        .where("household_id", "=", householdId)
        .where("id", "=", meetingId)
        .where("status", "=", "failed")
        .where(unlessAnotherIsIn(householdId, meetingId, barredBy))
        .executeTakeFirst();
      if (updated.numUpdatedRows > 0n) return ok(undefined);
      const stored = await makePostgresMeetingsRepository(transaction).find(householdId, meetingId);
      return err(stored?.status === "failed" ? "no-entitlement" : "not-failed");
    }),

  stalledProcessing: async (now, limit) =>
    (
      await db
        .selectFrom("meetings")
        .selectAll()
        .where((eb) =>
          eb.or([
            eb.and([eb("status", "=", "uploaded"), eb("started_at", "<=", unclaimedUploadCutoff(now))]),
            eb.and([
              eb("status", "=", "processing"),
              eb.or([eb("processing_lease_until", "is", null), eb("processing_lease_until", "<=", now)]),
            ]),
          ]),
        )
        .orderBy("started_at")
        .limit(limit)
        .execute()
    ).map(toMeeting),

  countTowardsTheDailyLimit: async (householdId, { since, upTo }) => {
    let query = db
      .selectFrom("meetings")
      .select((eb) => eb.fn.countAll<string>().as("count"))
      .where("household_id", "=", householdId)
      .where("consent", "is not", null)
      .where("recording_discarded", "=", false)
      .where("started_at", ">=", since);
    if (upTo) query = query.where("started_at", "<=", upTo);
    const { count } = await query.executeTakeFirstOrThrow();
    return Number(count);
  },

  newestPageFor: async (householdId, { statuses, before, limit }) => {
    if (statuses.length === 0) return [];
    let query = db
      .selectFrom("meetings")
      .selectAll()
      .where("household_id", "=", householdId)
      .where("status", "in", statuses);
    if (before) query = query.where("started_at", "<", before);
    return (await query.orderBy("started_at", "desc").limit(limit).execute()).map(toMeeting);
  },

  allFor: async (householdId) =>
    (
      await db
        .selectFrom("meetings")
        .selectAll()
        .where("household_id", "=", householdId)
        .orderBy("started_at")
        .execute()
    ).map(toMeeting),

  deleteFor: async (householdId) => {
    await db.deleteFrom("meetings").where("household_id", "=", householdId).execute();
  },
});
