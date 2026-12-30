import type { S3ClientConfig } from "@aws-sdk/client-s3";
import { Readable } from "node:stream";
import type { Clock } from "../clock/ports";

type StoredObject = { readonly bytes: Uint8Array; readonly writtenAt: Date };
type S3Request = {
  readonly method: string;
  readonly path: string;
  readonly query: Readonly<Record<string, string>>;
  readonly headers: Readonly<Record<string, string>>;
  readonly body?: unknown;
};
type Answer = { readonly status: number; readonly body?: string | Uint8Array; readonly headers?: Readonly<Record<string, string>> };

const KEYS_PER_PAGE = 2;

export const s3Error = (status: number, code: string, message = code): Answer => ({
  status,
  body: `<?xml version="1.0" encoding="UTF-8"?><Error><Code>${code}</Code><Message>${message}</Message></Error>`,
});

const bytesOf = (body: unknown) => (body instanceof Uint8Array ? body : new TextEncoder().encode(typeof body === "string" ? body : ""));

export const makeStandInS3 = (clock: Pick<Clock, "now">, answerInstead: (request: S3Request) => Answer | undefined = () => undefined) => {
  const objects = new Map<string, StoredObject>();
  const keyIn = (path: string) => decodeURIComponent(path).slice(1);

  const list = ({ prefix = "", delimiter, "continuation-token": after = "" }: S3Request["query"]): Answer => {
    const entries = [...objects.keys()]
      .filter((key) => key.startsWith(prefix))
      .map((key) => {
        const end = delimiter ? key.indexOf(delimiter, prefix.length) : -1;
        return end === -1 ? key : key.slice(0, end + 1);
      });
    const remaining = [...new Set(entries)].toSorted().filter((entry) => entry > after);
    const page = remaining.slice(0, KEYS_PER_PAGE);
    const items = page.map((entry) => {
      const object = objects.get(entry);
      return object
        ? `<Contents><Key>${entry}</Key><LastModified>${object.writtenAt.toISOString()}</LastModified></Contents>`
        : `<CommonPrefixes><Prefix>${entry}</Prefix></CommonPrefixes>`;
    });
    const isTruncated = remaining.length > page.length;
    const next = isTruncated ? `<NextContinuationToken>${page.at(-1)}</NextContinuationToken>` : "";
    return { status: 200, body: `<ListBucketResult><IsTruncated>${isTruncated}</IsTruncated>${next}${items.join("")}</ListBucketResult>` };
  };

  const copy = (key: string, source: string, headers: S3Request["headers"]): Answer => {
    if (headers["x-amz-object-annotation-directive"] !== "EXCLUDE") return s3Error(403, "AccessDenied");
    const copied = objects.get(keyIn(source.slice(source.indexOf("/"))));
    if (!copied) return s3Error(404, "NoSuchKey");
    if (headers["if-none-match"] === "*" && objects.has(key)) return s3Error(412, "PreconditionFailed");
    objects.set(key, { ...copied, writtenAt: clock.now() });
    return { status: 200, body: "<CopyObjectResult><ETag>&quot;1&quot;</ETag></CopyObjectResult>" };
  };

  const answer = (request: S3Request): Answer => {
    const key = keyIn(request.path);
    const object = objects.get(key);
    const source = request.headers["x-amz-copy-source"];
    if (request.method === "GET" && !key) return list(request.query);
    if (request.method === "PUT" && source) return copy(key, source, request.headers);
    if (request.method === "PUT") {
      objects.set(key, { bytes: bytesOf(request.body), writtenAt: clock.now() });
      return { status: 200 };
    }
    if (request.method === "DELETE") {
      objects.delete(key);
      return { status: 204 };
    }
    if (!object) return s3Error(404, "NoSuchKey");
    const headers = { "content-length": String(object.bytes.byteLength) };
    return request.method === "HEAD" ? { status: 200, headers } : { status: 200, headers, body: object.bytes };
  };

  const requestHandler: S3ClientConfig["requestHandler"] = {
    handle: async (request: S3Request) => {
      const { status, body = "", headers = {} } = answerInstead(request) ?? answer(request);
      const sent = request.method === "HEAD" ? "" : body;
      return { response: { statusCode: status, headers, body: Readable.from([Buffer.from(sent)]) } };
    },
  };

  const throughUrl = (method: "GET" | "PUT", url: string, body?: Uint8Array): Answer => {
    const { pathname, searchParams } = new URL(url);
    const signedAt = searchParams.get("X-Amz-Date")?.replace(/^(....)(..)(..T..)(..)/, "$1-$2-$3:$4:") ?? "";
    const expiresAt = Date.parse(signedAt) + Number(searchParams.get("X-Amz-Expires")) * 1_000;
    if (!(expiresAt > clock.now().getTime())) return s3Error(403, "AccessDenied");
    return answer({ method, path: pathname, query: {}, headers: {}, body });
  };

  return {
    requestHandler,
    throughUrl,
    names: () => [...objects.keys()].toSorted(),
    remove: (key: string) => objects.delete(key),
    put: (key: string, bytes: Uint8Array) => objects.set(key, { bytes, writtenAt: clock.now() }),
  };
};
