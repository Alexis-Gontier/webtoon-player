import { defineConfig } from 'astro/config';
import svelte from '@astrojs/svelte';
import sitemap from '@astrojs/sitemap';
import { readFileSync } from 'node:fs';
import { chapterImages } from './integrations/chapter-images.mjs';

// lastmod du sitemap : date de mise en ligne de chaque chapitre ; l’accueil prend celle du dernier.
const chapterDates = new Map(
  JSON.parse(readFileSync(new URL('./src/data/chapters.json', import.meta.url), 'utf-8')).map(c => [String(c.n), c.date]),
);
const latestDate = [...chapterDates.values()].sort().at(-1);
const lastmod = item => {
  const path = new URL(item.url).pathname.replace(process.env.BASE_PATH ?? '', '/').replace(/\/+/g, '/');
  const date = path === '/' ? latestDate : chapterDates.get(path.match(/^\/chapitre\/(\d+)\/$/)?.[1]);
  return date ? { ...item, lastmod: date } : item;
};

export default defineConfig({
  // Adresse publique : SITE_URL=https://mon-domaine.fr pnpm build. Toutes les URL absolues en dépendent.
  site: process.env.SITE_URL ?? 'https://player-fr.example',
  // Sous-dossier éventuel (GitHub Pages : BASE_PATH=/webtoon-player). Tous les liens internes passent par withBase().
  base: process.env.BASE_PATH ?? '/',
  trailingSlash: 'always',
  prefetch: true,
  integrations: [svelte(), sitemap({ serialize: lastmod }), chapterImages()],
});
