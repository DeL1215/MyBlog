import { getCollection } from 'astro:content';

/** 草稿只在本機預覽（npm run dev）出現，正式建置一律排除。 */
const visible = ({ data }: { data: { draft: boolean } }) => import.meta.env.DEV || !data.draft;

export async function getWorks() {
  return (await getCollection('works', visible)).sort((a, b) => b.data.date.localeCompare(a.data.date));
}

export async function getPosts() {
  return (await getCollection('posts', visible)).sort((a, b) => b.data.publishedAt.valueOf() - a.data.publishedAt.valueOf());
}

/** 作品的時間：有寫 period 就用，沒有就寫成「2026 年 8 月」 */
export const workTime = ({ date, period }: { date: string; period?: string }) => period ?? `${date.slice(0, 4)} 年 ${Number(date.slice(5))} 月`;

export const formatDate = (date: Date) => date.toISOString().slice(0, 10);
