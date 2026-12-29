import assert from "node:assert/strict";
import { after, test } from "node:test";
import { createServer } from "vite";

const requests: { url: string; init: RequestInit }[] = [];
let respond: () => Response = () => new Response(null, { status: 500 });
const net = {
  fetch: async (url: string, init: RequestInit): Promise<Response> => {
    requests.push({ url, init });
    return respond();
  },
};
(globalThis as typeof globalThis & { __downloadNet: typeof net }).__downloadNet = net;
const vite = await createServer({
  configFile: false,
  cacheDir: "node_modules/.vite-image-download-tests",
  optimizeDeps: { noDiscovery: true, include: [] },
  plugins: [
    {
      name: "mock-electron",
      enforce: "pre",
      resolveId: (id) => (id === "electron" ? "\0download-electron" : undefined),
      load: (id) =>
        id === "\0download-electron" ? "export const net = globalThis.__downloadNet;" : undefined,
    },
  ],
  ssr: { noExternal: ["electron"] },
  server: { middlewareMode: true, hmr: false, ws: false, watch: null },
  appType: "custom",
});
after(() => vite.close());
const { downloadImage } = await vite.ssrLoadModule("/src/main/native/image-download.ts");

const image = (body: BodyInit): Response =>
  new Response(body, { headers: { "content-type": "image/png; charset=binary" } });

test("only plain web links are requested", async () => {
  for (const url of [
    "file:///C:/Windows/win.ini",
    "api://local/x",
    "data:image/png;base64,AA==",
    "https://user:secret@example.com/a.png",
    "not a link",
    null,
  ])
    await assert.rejects(downloadImage(url), TypeError);
  assert.equal(requests.length, 0);
});

test("an image is returned with its name and type, without sending cookies", async () => {
  respond = () => image("bytes");
  const result = await downloadImage("https://example.com/a/red%20cat.png?size=large");
  assert.equal(result.displayName, "red cat.png");
  assert.equal(result.mediaType, "image/png");
  assert.equal(Buffer.from(result.bytes).toString(), "bytes");
  assert.equal(requests.at(-1)?.init.credentials, "omit");
});

test("pages and failed requests are refused", async () => {
  respond = () => new Response("<html>", { headers: { "content-type": "text/html" } });
  await assert.rejects(downloadImage("https://example.com/page"));
  respond = () => new Response("no", { status: 404, headers: { "content-type": "image/png" } });
  await assert.rejects(downloadImage("https://example.com/missing.png"));
});

test("a download stops at the size limit when no length is declared", async () => {
  let sent = 0;
  let cancelled = false;
  respond = () =>
    image(
      new ReadableStream({
        pull: (controller) => {
          sent += 1;
          controller.enqueue(new Uint8Array(1024 * 1024));
        },
        cancel: () => {
          cancelled = true;
        },
      }),
    );
  await assert.rejects(downloadImage("https://example.com/endless.png"));
  assert.ok(cancelled);
  assert.ok(sent < 20);
});
