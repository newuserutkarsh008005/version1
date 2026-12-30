const assert = require("node:assert/strict");
const { spawn } = require("node:child_process");
const { createServer } = require("node:net");
const path = require("node:path");
const { after, test } = require("node:test");

let processHandle;
let baseUrl;

async function reservePort() {
  const server = createServer();
  await new Promise((resolve, reject) => server.once("error", reject).listen(0, "127.0.0.1", resolve));
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("Could not reserve test port");
  await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  return address.port;
}

async function startServer() {
  const port = await reservePort();
  baseUrl = `http://127.0.0.1:${port}`;
  processHandle = spawn(process.execPath, ["server.js"], {
    cwd: path.resolve(__dirname, ".."),
    env: { ...process.env, PORT: String(port), GROQ_API_KEY: "test-only-key" },
    stdio: "ignore"
  });
  processHandle.once("exit", (code) => {
    if (code !== null && code !== 0) processHandle.spawnError = new Error(`Server exited with code ${code}`);
  });

  for (let attempt = 0; attempt < 50; attempt += 1) {
    if (processHandle.exitCode !== null) throw processHandle.spawnError ?? new Error("Server exited before becoming ready");
    try {
      const response = await fetch(baseUrl, { signal: AbortSignal.timeout(250) });
      return response;
    } catch {
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
  }
  throw new Error("Server did not become ready within five seconds");
}

after(() => {
  if (processHandle && processHandle.exitCode === null) processHandle.kill("SIGTERM");
});

test("health endpoint responds and invalid chat requests are rejected without provider access", async () => {
  const health = await startServer();
  assert.equal(health.status, 200);
  assert.match(await health.text(), /Astra backend running/);

  const invalidChat = await fetch(`${baseUrl}/chat`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({})
  });
  assert.equal(invalidChat.status, 400);
  assert.deepEqual(await invalidChat.json(), { error: "Invalid message." });
});
