import assert from "node:assert/strict";
import { fork } from "node:child_process";
import { once } from "node:events";
import test from "node:test";

test("Node adapter parses nested query objects and arrays over HTTP", { timeout: 15000 }, async () => {
  const child = fork(new URL("./query-parser-app.mjs", import.meta.url), [], {
    execArgv: [],
    env: { ...process.env, PORT: "0" },
    stdio: ["ignore", "ignore", "pipe", "ipc"],
  });
  let errors = "";
  child.stderr!.on("data", (chunk: Buffer) => { errors += chunk.toString(); });
  const exit = once(child, "exit");
  try {
    const port = await Promise.race([
      once(child, "message").then(([message]) => (message as { port: number }).port),
      exit.then(() => { throw new Error(`Application exited before listening\n${errors}`); }),
    ]);
    const response = await fetch(
      `http://127.0.0.1:${port}/query-parser?filter[status]=active&filter[sort][direction]=desc&tags[]=alpha&tags[]=beta&page=2`,
    );

    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), {
      filter: { status: "active", sort: { direction: "desc" } },
      tags: ["alpha", "beta"],
      page: "2",
    });
  } finally {
    child.kill("SIGTERM");
    await exit;
  }
});
