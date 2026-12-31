/* eslint-disable @typescript-eslint/explicit-module-boundary-types */
import { JSDOM } from "jsdom";
import Parser from "rss-parser";

import { FetchOptions, fetchText } from "./http";
import { News } from "./types";
import { logger } from "./util";

/** TLDR marks its ads by ending the title with "(Sponsor)". */
export const isSponsored = (title: string): boolean =>
  /\(sponsor(ed)?\)\s*$/i.test(title);

export const getRSSFeed = async (
  feed: string,
  options?: FetchOptions,
): Promise<Parser.Output<Record<string, unknown>>> => {
  logger.info(`Fetching feed for ${feed}`);
  // Fetch with axios rather than parser.parseURL: rss-parser leaves the socket
  // of a non-2xx response open (it never reads or destroys the body), which kept
  // the process alive for hours after a 429 and hit the 6h job limit.
  const xml = await fetchText(feed, options);
  return await new Parser().parseString(xml);
};

export const fetchNews = async (
  url: string,
  options?: FetchOptions,
): Promise<News[]> => {
  logger.info(`Downloading site from ${url}`);
  try {
    const html = await fetchText(url, options);
    const site = new JSDOM(html);
    const doc = site.window.document;

    const news: News[] = [];

    // We get all the headers
    const headers = doc.querySelectorAll("h3");
    logger.info(`Found ${headers.length} headers. Parsing them`);
    for (const header of headers.values()) {
      const title = header.textContent;
      const link = header.parentElement?.getAttribute("href");
      const content =
        header.parentElement?.parentElement?.querySelector("div")?.textContent;
      if (!title || !link || !content) {
        logger.debug(
          `Skipping null elements: ${title ?? "title"} ${url} ${
            content ?? "content"
          }`,
        );
        continue;
      }
      if (isSponsored(title)) {
        logger.debug(`Skipping sponsored article: ${title}`);
        continue;
      }

      news.push({ title, link, content });
    }

    site.window.close();
    return news;
  } catch (error) {
    logger.info(
      `Failed to fetch news from ${url}: ${error instanceof Error ? error.message : String(error)}`,
    );
    return [];
  }
};
