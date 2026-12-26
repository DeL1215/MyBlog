import rss from '@astrojs/rss';
import { siteConfig } from '../config/site';
import { getPosts } from '../utils/content';
import { withBase } from '../utils/paths';

export async function GET(context: { site: URL }) {
  return rss({
    title: `${siteConfig.name}的文章`,
    description: siteConfig.description,
    site: new URL(withBase('/'), context.site),
    items: (await getPosts()).map((post) => ({
      title: post.data.title,
      description: post.data.description,
      pubDate: post.data.publishedAt,
      link: withBase(`/blog/${post.id}/`),
    })),
  });
}
