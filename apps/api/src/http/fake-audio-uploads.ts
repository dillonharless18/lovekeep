import { MAX_AUDIO_BYTES } from "@kin/shared";
import type { FastifyInstance } from "fastify";
import { FAKE_AUDIO_UPLOAD_PATH, type FakeAudioStore } from "../audio/fake-audio-store";

export type FakeAudioUploads = Pick<FakeAudioStore, "receive" | "uploadOrigin">;

export const registerFakeAudioUploads = (server: FastifyInstance, audioStore: FakeAudioUploads) =>
  server.register(async (uploads) => {
    uploads.removeAllContentTypeParsers();
    uploads.addContentTypeParser("*", { parseAs: "buffer", bodyLimit: MAX_AUDIO_BYTES + 1 }, (_request, body, done) =>
      done(null, body),
    );

    uploads.put(`${FAKE_AUDIO_UPLOAD_PATH}/*`, async (request, reply) => {
      const audio = request.body instanceof Buffer ? new Uint8Array(request.body) : new Uint8Array();
      const received = audioStore.receive({ url: `${audioStore.uploadOrigin}${request.url}` }, audio);
      return reply.code(received === "stored" ? 201 : 403).send();
    });
  });
