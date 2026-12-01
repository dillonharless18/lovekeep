import type { IncomingMessage, Server } from "node:http";
import { duplexPair } from "node:stream";

export type RawConnection = {
  readonly send: (text: string) => void;
  readonly abandon: () => void;
  readonly closed: Promise<string>;
};

const checkingTimeouts = new WeakSet<Server>();

export const openRawConnection = (server: Server): RawConnection => {
  if (!checkingTimeouts.has(server)) {
    checkingTimeouts.add(server);
    // node:http starts checking request timeouts on "listening", which a server fed only in-memory connections never emits.
    server.emit("listening");
  }
  const [client, serverSide] = duplexPair();
  server.emit("connection", serverSide);
  const received: Buffer[] = [];
  client.on("data", (chunk: Buffer) => received.push(chunk));
  const closed = new Promise<string>((resolve) => {
    client.on("close", () => resolve(Buffer.concat(received).toString()));
  });
  return { send: (text) => client.write(text), abandon: () => client.destroy(), closed };
};

export const stalledJsonRequest = (path: string) =>
  `POST ${path} HTTP/1.1\r\nHost: kin.test\r\nContent-Type: application/json\r\nContent-Length: 1000\r\n\r\n{"topic":`;

export const nextRequestTo = (server: Server) =>
  new Promise<IncomingMessage>((resolve) => server.once("request", resolve));
