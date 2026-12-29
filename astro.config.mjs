import { defineConfig } from 'astro/config';
import sitemap from '@astrojs/sitemap';
import slimFonts from './tools/slim-fonts.mjs';

const base = '/MyBlog';

export default defineConfig({
  site: 'https://del1215.github.io',
  base,
  devToolbar: { enabled: false },
  markdown: { syntaxHighlight: false },
  integrations: [sitemap(), slimFonts()],
  // 舊版網站的頁面都併到首頁
  redirects: {
    '/about': `${base}/`,
    '/achievements': `${base}/#works`,
    '/blog': `${base}/#posts`,
  },
});
