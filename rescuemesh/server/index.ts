import path from "node:path";
import { fileURLToPath } from "node:url";
import express from "express";
import { createApp } from "./app";
import { createDb, seedAdmin } from "./db";

const db = createDb();
seedAdmin(db);

const app = createApp(db);
const port = Number(process.env.PORT ?? 3000);
const isProduction = process.env.NODE_ENV === "production";

if (isProduction) {
  const clientDir = fileURLToPath(new URL("../dist/client", import.meta.url));
  app.use(express.static(clientDir));
  app.use((req, res, next) => {
    if (req.method === "GET" && !req.path.startsWith("/api")) {
      res.sendFile(path.join(clientDir, "index.html"));
      return;
    }
    next();
  });
  app.listen(port, () => {
    console.log(`[rescuemesh] الإنتاج: http://localhost:${port}`);
  });
} else {
  const { createServer } = await import("vite");
  const vite = await createServer({
    server: { middlewareMode: true },
    appType: "spa",
  });
  app.use(vite.middlewares);
  app.listen(port, () => {
    console.log(`[rescuemesh] التطوير: http://localhost:${port}`);
  });
}
