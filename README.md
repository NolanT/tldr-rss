# TLDR RSS

[![Update RSS](https://github.com/Bullrich/tldr-rss/actions/workflows/deploy.yml/badge.svg)](https://github.com/Bullrich/tldr-rss/actions/workflows/deploy.yml)

Recollection of [TLDR](https://tldr.tech) feeds. Unified into a single RSS feed.

Why?

Because `TLDR` feed publishes only one article per day, but inside this article it has many articles (around 12). I created this tool to access all of them from my RSS reader instead of having to go into each single one individually.

## Configuration

### Environment Variables

- `MAX_DAYS` (optional): Maximum number of days in the past to fetch articles from. Defaults to 10 if not set.
- `SITE_URL` (optional): Address where the feeds are published. It is used for the links inside each feed, and to reuse the published copy when a newsletter can't be downloaded. Defaults to the GitHub Pages address of the repository in `GITHUB_REPOSITORY` (`https://<owner>.github.io/<repo>`, set automatically in GitHub Actions), or `https://bullrich.dev/tldr-rss` outside of it. Set it if you use a custom domain.

Example:
```bash
MAX_DAYS=7 yarn start  # Fetch articles from the last 7 days
```
