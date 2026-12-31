export type News = { title: string; link: string; content: string };

export type NewsWithDate = News & { date: string };
