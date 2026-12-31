import { setFailed, summary } from "@actions/core";

import { writeHtmlFeed } from "./html";
import { fetchNews, getRSSFeed } from "./news";
import { fetchPublishedPosts } from "./published";
import { selectRecentItems } from "./recent";
import { writeRssFeed } from "./rss";
import { NewsWithDate } from "./types";
import { logger } from "./util";

const RSS_BASE_URL = "https://tldr.tech/api/rss";

// Maximum number of days to fetch, configurable via environment variable
const MAX_DAYS = parseInt(process.env.MAX_DAYS || "10", 10);

// Add rss feed to create a new one
const feeds: string[] = [
  "tech",
  "ai",
  "crypto",
  "founders",
  "design",
  "devops",
  "data",
  "infosec",
  "it",
];

// feed.html combines every newsletter, so it needs more room than the default 50
const MAX_COMBINED_ARTICLES = 150;

/** Published feeds only keep seconds, so compare dates at that precision. */
const toSeconds = (date: string) => Math.floor(Date.parse(date) / 1000);

/** Downloads one newsletter's recent articles. Throws if there are none. */
const fetchFeed = async (
  feedName: string,
  cutoffDate: Date,
): Promise<NewsWithDate[]> => {
  const feed = `${RSS_BASE_URL}/${feedName}`;
  logger.debug(`Searching for feed for ${feed}`);
  const feedNews: NewsWithDate[] = [];
  const emptyDates: string[] = [];
  const rssNews = await getRSSFeed(feed);

  // Filter items by date before processing
  const recentItems = selectRecentItems(rssNews.items, cutoffDate);

  logger.info(
    `Found ${rssNews.items.length} total items, ${recentItems.length} within the last ${MAX_DAYS} days`,
  );

  for (const item of recentItems) {
    if (item.link && item.isoDate) {
      logger.info(`Downloading news from ${item.link} for ${item.isoDate}`);
      const news = await fetchNews(item.link);
      logger.debug(`Downloaded ${news.length} articles`);
      if (news.length === 0) emptyDates.push(item.isoDate);
      for (const currentNews of news) {
        logger.debug(JSON.stringify(currentNews));
        feedNews.push({ ...currentNews, date: item.isoDate });
      }
    }
  }

  if (feedNews.length === 0) {
    throw new Error(`No articles found for ${feedName}`);
  }

  if (emptyDates.length > 0) {
    const missing = new Set(emptyDates.map(toSeconds));
    const links = new Set(feedNews.map(({ link }) => link));
    const published = (await fetchPublishedPosts(feedName)).filter(
      ({ date, link }) => missing.has(toSeconds(date)) && !links.has(link),
    );
    logger.warn(
      `No articles in the ${feedName} issues of ${emptyDates.join(", ")}. Added ${published.length} published articles instead`,
    );
    feedNews.push(...published);
  }

  return feedNews;
};

const fetchFeeds = async (): Promise<NewsWithDate[]> => {
  const dateWithNews: NewsWithDate[] = [];
  const cutoffDate = new Date();
  cutoffDate.setDate(cutoffDate.getDate() - MAX_DAYS);

  logger.info(
    `Fetching news from the last ${MAX_DAYS} days (since ${cutoffDate.toISOString()})`,
  );

  let failedFeeds = 0;
  for (const feedName of feeds) {
    let feedNews: NewsWithDate[];
    try {
      feedNews = await fetchFeed(feedName, cutoffDate);
    } catch (error) {
      failedFeeds++;
      const reason = error instanceof Error ? error.message : String(error);
      feedNews = await fetchPublishedPosts(feedName);
      if (feedNews.length === 0) {
        logger.warn(
          `Skipping ${feedName}: ${reason}, and there is no published copy`,
        );
        continue;
      }
      logger.warn(`Keeping the published copy of ${feedName}: ${reason}`);
    }

    await writeRssFeed(feedName, feedNews);

    // Generate HTML page for tech, ai, and design feeds
    if (feedName === "tech" || feedName === "ai" || feedName === "design") {
      await writeHtmlFeed(feedName, feedNews);
    }

    dateWithNews.push(...feedNews);
  }

  if (failedFeeds === feeds.length) {
    throw new Error(
      "Every newsletter failed, so there is nothing new to deploy",
    );
  }

  logger.debug(`All news: ${JSON.stringify(dateWithNews)}`);

  await writeRssFeed("feed", dateWithNews);
  await writeHtmlFeed("feed", dateWithNews, MAX_COMBINED_ARTICLES);
  return dateWithNews;
};

const summarizeNews = async (news: NewsWithDate[]): Promise<void> => {
  let text = summary
    .addHeading(`RSS news for ${new Date().toDateString()}`, 1)
    .addTable([
      [{ data: "Source", header: true }],
      ...feeds.map((feed) => [`<a href=${feed}>${feed}</a>`]),
    ])
    .addEOL();
  for (const { title, content, date, link } of news) {
    text = text
      .addHeading(`<a href=${link}>${title}</a>`, 3)
      .addEOL()
      .addHeading(new Date(date).toDateString(), 5)
      .addEOL()
      .addQuote(content)
      .addEOL();
  }

  await text.write();
};

fetchFeeds().then(summarizeNews).catch(setFailed);
