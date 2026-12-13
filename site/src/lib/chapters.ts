import { getCollection } from 'astro:content';

type Page = { name: string; en: string; fr: string; w: number; h: number };
export type Chapter = { n: number; date: string; pages: Page[] };

export async function getChapters(): Promise<Chapter[]> {
  return (await getCollection('chapters')).map(entry => entry.data).sort((a, b) => a.n - b.n);
}
