import { createServer, IncomingMessage, Server, ServerResponse } from "http";
import { AddressInfo } from "net";

import { parseRetryAfter } from "../http";
import { fetchNews, getRSSFeed, isSponsored } from "../news";

type Handler = (req: IncomingMessage, res: ServerResponse) => void;

const RSS = `<?xml version="1.0"?>
<rss version="2.0"><channel><title>Test</title>
<item><title>Test</title><link>https://example.com/a</link><pubDate>Wed, 25 Nov 2026 10:00:00 GMT</pubDate></item>
</channel></rss>`;

// Fast retries so tests don't wait on real backoff
const FAST = { baseDelayMs: 1, maxDelayMs: 20, timeoutMs: 1_000 };

let server: Server;
let baseUrl: string;
let handler: Handler;
let requests: number;

beforeEach(async () => {
  requests = 0;
  server = createServer((req, res) => {
    requests++;
    handler(req, res);
  });
  // Like a CDN that never closes idle connections
  server.keepAliveTimeout = 0;
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterEach(async () => {
  server.closeAllConnections();
  await new Promise<void>((resolve) => server.close(() => resolve()));
});

/** Responds with each status in turn, then 200 with `body`. */
const respondWith =
  (statuses: number[], body: string, headers: Record<string, string> = {}) =>
  (_req: IncomingMessage, res: ServerResponse) => {
    const status = statuses[requests - 1] ?? 200;
    res.writeHead(status, status === 200 ? {} : headers);
    // A large error body that the client must consume or discard
    res.end(status === 200 ? body : "x".repeat(200_000));
  };

describe("getRSSFeed", () => {
  it("parses a feed", async () => {
    handler = respondWith([], RSS);
    const result = await getRSSFeed(`${baseUrl}/rss`, FAST);
    expect(result.items).toHaveLength(1);
    expect(result.items[0].title).toBe("Test");
    expect(requests).toBe(1);
  });

  it("retries 429 and 5xx responses until it succeeds", async () => {
    handler = respondWith([429, 503, 429], RSS);
    const result = await getRSSFeed(`${baseUrl}/rss`, FAST);
    expect(result.items).toHaveLength(1);
    expect(requests).toBe(4);
  });

  it("gives up after the configured number of retries", async () => {
    handler = respondWith([429, 429, 429, 429], RSS);
    await expect(
      getRSSFeed(`${baseUrl}/rss`, { ...FAST, retries: 2 }),
    ).rejects.toThrow("429");
    expect(requests).toBe(3);
  });

  it("does not retry other 4xx responses", async () => {
    handler = respondWith([404], RSS);
    await expect(getRSSFeed(`${baseUrl}/rss`, FAST)).rejects.toThrow("404");
    expect(requests).toBe(1);
  });

  it("times out a request that never answers", async () => {
    handler = () => {
      /* never respond */
    };
    await expect(
      getRSSFeed(`${baseUrl}/rss`, { ...FAST, timeoutMs: 100, retries: 1 }),
    ).rejects.toThrow();
    expect(requests).toBe(2);
  });

  it("does not leave the error response's connection open after a 429", async () => {
    // Regression: rss-parser's parseURL never read or closed a non-2xx response,
    // so its socket kept the process alive until the 6h job limit.
    handler = respondWith([429], RSS);
    await getRSSFeed(`${baseUrl}/rss`, FAST);
    const open = await new Promise<number>((resolve, reject) =>
      server.getConnections((err, count) =>
        err ? reject(err) : resolve(count),
      ),
    );
    // At most the one idle keep-alive socket from the successful request
    expect(open).toBeLessThanOrEqual(1);
  });
});

describe("fetchNews", () => {
  const PAGE = `<html><body>
    <div><a href="https://example.com/story"><h3>Story</h3></a><div>Summary</div></div>
    <div><h3>No link</h3></div>
  </body></html>`;

  it("extracts articles and skips incomplete ones", async () => {
    handler = respondWith([], PAGE);
    const news = await fetchNews(`${baseUrl}/tech/2026-11-25`, FAST);
    expect(news).toEqual([
      { title: "Story", link: "https://example.com/story", content: "Summary" },
    ]);
  });

  it("leaves out sponsored articles", async () => {
    handler = respondWith(
      [],
      `<div><a href="https://example.com/ad"><h3>Buy this (Sponsor)</h3></a><div>Ad</div></div>${PAGE}`,
    );
    const news = await fetchNews(`${baseUrl}/tech/2026-11-25`, FAST);
    expect(news.map(({ title }) => title)).toEqual(["Story"]);
  });

  it("returns an empty array on 404 without retrying", async () => {
    handler = respondWith([404], PAGE);
    expect(await fetchNews(`${baseUrl}/tech/missing`, FAST)).toEqual([]);
    expect(requests).toBe(1);
  });

  it("retries a 429 before giving up on the page", async () => {
    handler = respondWith([429], PAGE);
    const news = await fetchNews(`${baseUrl}/tech/2026-11-25`, FAST);
    expect(news).toHaveLength(1);
    expect(requests).toBe(2);
  });

  it("returns an empty array when the host can't be reached", async () => {
    const result = await fetchNews("http://127.0.0.1:1/unreachable", {
      ...FAST,
      retries: 1,
    });
    expect(result).toEqual([]);
  });
});

describe("isSponsored", () => {
  it.each(["Buy this (Sponsor)", "Buy this (sponsored) \n"])(
    "matches %j",
    (title) => {
      expect(isSponsored(title)).toBe(true);
    },
  );

  it.each([
    "Sponsor a developer (5 minute read)",
    "Why (Sponsor) labels matter (3 minute read)",
  ])("keeps %j", (title) => {
    expect(isSponsored(title)).toBe(false);
  });
});

describe("parseRetryAfter", () => {
  it("reads seconds", () => {
    expect(parseRetryAfter("30")).toBe(30_000);
  });

  it("reads an HTTP date", () => {
    const now = Date.parse("Wed, 25 Nov 2026 10:00:00 GMT");
    expect(parseRetryAfter("Wed, 25 Nov 2026 10:00:20 GMT", now)).toBe(20_000);
  });

  it("ignores missing or invalid values", () => {
    expect(parseRetryAfter(undefined)).toBeUndefined();
    expect(parseRetryAfter("soon")).toBeUndefined();
  });
});
