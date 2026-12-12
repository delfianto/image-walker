const api = Bun.spawn(["bun", "--watch", "server/index.ts"], {
  env: { ...process.env, HOST: "127.0.0.1", PORT: "4312" },
  stdout: "inherit",
  stderr: "inherit",
});
const web = Bun.spawn(["vp", "dev"], { stdout: "inherit", stderr: "inherit" });
process.on("SIGINT", () => {
  api.kill();
  web.kill();
});
process.on("SIGTERM", () => {
  api.kill();
  web.kill();
});
const exitCode = await Promise.race([api.exited, web.exited]);
api.kill();
web.kill();
process.exitCode = exitCode;

export {};
