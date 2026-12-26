import { MAX_AUDIO_BYTES } from "@lovekeep/shared";
import type { FastifyPluginAsync } from "fastify";
import { FAKE_AUDIO_UPLOAD_PATH, type FakeAudioStore } from "../audio/fake-audio-store";

export const fakeAudioUploadRoutes =
  (audioStore: Pick<FakeAudioStore, "receive" | "isOpenSlot">): FastifyPluginAsync =>
  async (uploads) => {
    uploads.removeAllContentTypeParsers();
    uploads.addContentTypeParser("*", { parseAs: "buffer", bodyLimit: MAX_AUDIO_BYTES + 1 }, (_request, body, done) =>
      done(null, body),
    );

    uploads.addHook("onRequest", async (request, reply) => {
      if (!audioStore.isOpenSlot({ url: request.url })) return reply.code(403).send();
    });

    uploads.put(`${FAKE_AUDIO_UPLOAD_PATH}/*`, async (request, reply) => {
      const audio = request.body instanceof Buffer ? new Uint8Array(request.body) : new Uint8Array();
      const received = audioStore.receive({ url: request.url }, audio);
      return reply.code(received === "stored" ? 201 : 403).send();
    });
  };
