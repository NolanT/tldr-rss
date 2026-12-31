import { mkdir, mkdtemp, readFile, rm } from "fs/promises";
import { createServer, Server } from "http";
import { AddressInfo } from "net";
import { tmpdir } from "os";
import { join } from "path";

import { fetchPublishedPosts, resolveSiteUrl, SITE_URL } from "../published";
import { writeRssFeed } from "../rss";

describe("fetchPublishedPosts", () => {
  let server: Server;
  let siteUrl: string;
  let files: Record<string, string>;

  beforeEach(async () => {
    files = {};
    server = createServer((req, res) => {
      const body = files[req.url ?? ""];
      res.writeHead(body === undefined ? 404 : 200);
      res.end(body);
    });
    await new Promise<void>((resolve) =>
      server.listen(0, "127.0.0.1", resolve),
    );
    siteUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}/tldr-rss`;
  });

  afterEach(async () => {
    server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });

  it("reads back the articles that writeRssFeed wrote", async () => {
    const posts = [
      {
        title: "Q&A <today>",
        link: "https://example.com/a?x=1&y=2",
        content: "Fish & <b>chips</b>",
        date: "2026-12-21T00:00:00.000Z",
      },
    ];
    const cwd = process.cwd();
    const dir = await mkdtemp(join(tmpdir(), "tldr-rss-"));
    await mkdir(join(dir, "site"));
    try {
      process.chdir(dir);
      await writeRssFeed("data", posts);
      files["/tldr-rss/data.rss"] = await readFile("./site/data.rss", "utf8");
    } finally {
      process.chdir(cwd);
      await rm(dir, { recursive: true });
    }

    expect(files["/tldr-rss/data.rss"]).toContain(
      `href="${SITE_URL}/data.rss"`,
    );
    expect(await fetchPublishedPosts("data", siteUrl)).toEqual(posts);
  });

  it("skips incomplete items", async () => {
    files["/tldr-rss/data.rss"] =
      `<rss version="2.0"><channel><item><title>No link</title></item></channel></rss>`;
    expect(await fetchPublishedPosts("data", siteUrl)).toEqual([]);
  });

  it("leaves out sponsored articles", async () => {
    const item = (title: string) =>
      `<item><title>${title}</title><guid>https://example.com/a</guid><description>Text</description><pubDate>Mon, 21 Dec 2026 00:00:00 GMT</pubDate></item>`;
    files["/tldr-rss/data.rss"] =
      `<rss version="2.0"><channel>${item("Buy this (Sponsor)")}${item("Sponsor a developer (5 minute read)")}</channel></rss>`;
    const posts = await fetchPublishedPosts("data", siteUrl);
    expect(posts.map(({ title }) => title)).toEqual([
      "Sponsor a developer (5 minute read)",
    ]);
  });

  it("returns nothing when there is no published copy", async () => {
    expect(await fetchPublishedPosts("data", siteUrl)).toEqual([]);
  });
});

describe("resolveSiteUrl", () => {
  it("prefers SITE_URL, without its trailing slash", () => {
    expect(
      resolveSiteUrl({
        SITE_URL: "https://example.com/feeds/",
        GITHUB_REPOSITORY: "NolanT/tldr-rss",
      }),
    ).toBe("https://example.com/feeds");
  });

  it("uses the repository's GitHub Pages address", () => {
    expect(resolveSiteUrl({ GITHUB_REPOSITORY: "NolanT/tldr-rss" })).toBe(
      "https://nolant.github.io/tldr-rss",
    );
  });

  it("falls back to the original site", () => {
    expect(resolveSiteUrl({})).toBe("https://bullrich.dev/tldr-rss");
  });
});
