import { once } from "node:events";
import { connect, createServer, type AddressInfo } from "node:net";

type Message = { readonly from: "client" | "server"; readonly hex: string };

export const startRecordingRelay = async (serverPort: number) => {
  const connections: Message[][] = [];
  const relay = createServer((client) => {
    const messages: Message[] = [];
    connections.push(messages);
    const server = connect(serverPort, "localhost");
    client.on("data", (chunk) => messages.push({ from: "client", hex: chunk.toString("hex") }));
    server.on("data", (chunk) => messages.push({ from: "server", hex: chunk.toString("hex") }));
    client.on("error", () => server.destroy()).pipe(server);
    server.on("error", () => client.destroy()).pipe(client);
  });
  relay.listen(0, "127.0.0.1");
  await once(relay, "listening");

  return {
    port: (relay.address() as AddressInfo).port,
    stop: async () => {
      relay.close();
      await once(relay, "close");
      return connections;
    },
  };
};
