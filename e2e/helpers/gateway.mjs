import net from "node:net";

// A proxy in front of the server, so the test can take the origin away during the offline
// phase. (WebKit's setOffline(true) rejects even service-worker responses:
// microsoft/playwright#42775.)
export async function startGateway(base) {
  const upstreamPort = Number(new URL(base).port);
  const connections = new Set();
  const gateway = net.createServer((socket) => {
    const upstream = net.connect(upstreamPort, "127.0.0.1");
    for (const connection of [socket, upstream]) {
      connections.add(connection);
      connection.on("close", () => connections.delete(connection));
      connection.on("error", () => {
        socket.destroy();
        upstream.destroy();
      });
    }
    socket.pipe(upstream).pipe(socket);
  });
  await new Promise((resolve) => gateway.listen(0, "127.0.0.1", resolve));
  const port = gateway.address().port;
  return {
    base: `http://127.0.0.1:${port}`,
    async stop() {
      for (const socket of connections) socket.destroy();
      if (gateway.listening) await new Promise((resolve) => gateway.close(resolve));
    },
    restart: () => new Promise((resolve) => gateway.listen(port, "127.0.0.1", resolve)),
  };
}
