import { getCollection } from 'astro:content';

/** 草稿只在本機預覽（npm run dev）出現，正式建置一律排除。 */
const visible = ({ data }: { data: { draft: boolean } }) => import.meta.env.DEV || !data.draft;

export async function getWorks() {
  return (await getCollection('works', visible)).sort((a, b) => b.data.date.localeCompare(a.data.date));
}

export async function getPosts() {
  const posts = (await getCollection('posts', visible)).sort((a, b) => b.data.publishedAt.valueOf() - a.data.publishedAt.valueOf());
  // 同一個系列跟著最新的那篇排在一起
  const lead = (post: (typeof posts)[number]) => (post.data.series ? posts.findIndex(({ data }) => data.series === post.data.series) : posts.indexOf(post));
  return posts.map((post) => ({ post, at: lead(post) })).sort((a, b) => a.at - b.at).map(({ post }) => post);
}

/** 作品的時間：有寫 period 就用，沒有就寫成「2026 年 8 月」 */
export const workTime = ({ date, period }: { date: string; period?: string }) => period ?? `${date.slice(0, 4)} 年 ${Number(date.slice(5))} 月`;

export const formatDate = (date: Date) => date.toISOString().slice(0, 10);
