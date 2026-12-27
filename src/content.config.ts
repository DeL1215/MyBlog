import { defineCollection } from 'astro:content';
import { glob } from 'astro/loaders';
import { z } from 'astro/zod';

const cover = {
  cover: z.string().optional(),
  coverAlt: z.string().optional(),
};

const requireCoverAlt = (data: { cover?: string; coverAlt?: string }) => !data.cover || Boolean(data.coverAlt?.trim());
const coverAltError = { path: ['coverAlt'], message: '設定 cover 時也必須提供 coverAlt。' };

const works = defineCollection({
  loader: glob({ pattern: '**/*.md', base: './src/content/works' }),
  schema: z.object({
    title: z.string(),
    description: z.string(),
    /** 選填：說明前面畫刪除線的字 */
    struck: z.string().optional(),
    /** 完成的年月，例如 '2026-08'；作品照這個排，新的在前 */
    date: z.string().regex(/^\d{4}-\d{2}$/),
    /** 選填：畫面上改顯示這段文字，例如「2026 年暑假」 */
    period: z.string().optional(),
    /** 使用的技術或媒材 */
    tools: z.array(z.string()).default([]),
    /** 個人或團隊、負責的部分 */
    role: z.string().optional(),
    ...cover,
    repositoryUrl: z.url().optional(),
    demoUrl: z.url().optional(),
    draft: z.boolean().default(false),
  }).refine(requireCoverAlt, coverAltError),
});

const posts = defineCollection({
  loader: glob({ pattern: '**/*.md', base: './src/content/posts' }),
  schema: z.object({
    title: z.string(),
    description: z.string(),
    publishedAt: z.coerce.date(),
    /** 選填：同一個系列的文章在列表裡排在一起 */
    series: z.string().optional(),
    ...cover,
    draft: z.boolean().default(false),
  }).refine(requireCoverAlt, coverAltError),
});

export const collections = { works, posts };
