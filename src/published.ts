import Parser from "rss-parser";

import { FetchOptions, fetchText } from "./http";
import { isSponsored } from "./news";
import { NewsWithDate } from "./types";
import { logger } from "./util";

/** Where the feeds are published, without a trailing slash. */
export const resolveSiteUrl = (env: NodeJS.ProcessEnv): string => {
  const [owner, repo] = (env.GITHUB_REPOSITORY ?? "").split("/");
  const url =
    env.SITE_URL ||
    (owner && repo
      ? `https://${owner.toLowerCase()}.github.io/${repo}`
      : "https://bullrich.dev/tldr-rss");
  return url.replace(/\/+$/, "");
};

export const SITE_URL = resolveSiteUrl(process.env);

/** Reads the articles of the currently published feed, or none if it can't be read. */
export const fetchPublishedPosts = async (
  feedName: string,
  siteUrl = SITE_URL,
  options: FetchOptions = { retries: 1 },
): Promise<NewsWithDate[]> => {
  const url = `${siteUrl}/${feedName}.rss`;
  try {
    const { items } = await new Parser().parseString(
      await fetchText(url, options),
    );
    const posts: NewsWithDate[] = [];
    for (const { title, guid, content, isoDate } of items) {
      if (title && guid && content && isoDate && !isSponsored(title)) {
        posts.push({ title, link: guid, content, date: isoDate });
      }
    }
    return posts;
  } catch (error) {
    logger.warn(
      `Could not read the published feed ${url}: ${error instanceof Error ? error.message : String(error)}`,
    );
    return [];
  }
};
