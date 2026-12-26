import { getCollection } from 'astro:content';

/** 草稿只在本機預覽（npm run dev）出現，正式建置一律排除。 */
const visible = ({ data }: { data: { draft: boolean } }) => import.meta.env.DEV || !data.draft;

export async function getWorks() {
  return (await getCollection('works', visible)).sort((a, b) => b.data.year - a.data.year);
}

export async function getPosts() {
  return (await getCollection('posts', visible)).sort((a, b) => b.data.publishedAt.valueOf() - a.data.publishedAt.valueOf());
}

export const formatDate = (date: Date) => date.toISOString().slice(0, 10);
