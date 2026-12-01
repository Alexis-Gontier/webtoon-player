// Retours des lecteurs : validation et mise en forme en issue GitHub.
// Partagé par le lecteur (navigateur) et la fonction Vercel api/feedback.ts : pas d’import Astro ici.

export const REPO = 'Alexis-Gontier/webtoon-player';

export const KINDS = {
  traduction: { label: 'Traduction', hint: 'Sens, faute, texte qui déborde', labels: ['traduction', 'retour-lecteur'] },
  clean: { label: 'Clean', hint: 'Anglais restant, bulle mal effacée, tache', labels: ['clean', 'retour-lecteur'] },
  general: { label: 'Autre', hint: 'Le site, une idée, un mot', labels: ['retour-lecteur'] },
} as const;
export type Kind = keyof typeof KINDS;

export const LIMITS = { message: 2000, proposal: 1000, contact: 80 } as const;
// En dessous, l’envoi vient presque sûrement d’un robot (formulaire rempli d’un coup).
export const MIN_ELAPSED_MS = 3000;

export interface Feedback {
  kind: Kind;
  chapter: number;
  page: number | null;
  file: string | null;
  // Coordonnées dans la planche d’origine, au format des {"point": [x, y]} de translations/.
  point: [number, number] | null;
  images: { en: string; fr: string } | null;
  message: string;
  proposal: string;
  contact: string;
  view: string;
  viewport: number;
}

// Charge utile envoyée par le lecteur : Feedback + champ piège + temps passé dans le formulaire.
export type Payload = Feedback & { website: string; elapsed: number };

type Check = { ok: true; value: Feedback } | { ok: false; error: string };

const isInt = (v: unknown, min: number, max: number): v is number =>
  Number.isInteger(v) && (v as number) >= min && (v as number) <= max;
const text = (v: unknown, max: number) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
// Planches du site seulement (même origine) : chapters_web/fr/chapter-231/004.webp ou chapters_fr/chapter-231/004.png.
const IMAGE_PATH = /^\/(?:[\w-]+\/)*chapters_(?:web\/)?(?:en|fr)\/chapter-\d+\/[\w-]+\.(?:webp|png|jpe?g)$/;

export function validate(raw: unknown): Check {
  if (typeof raw !== 'object' || raw === null) return { ok: false, error: 'Requête invalide.' };
  const r = raw as Record<string, unknown>;
  if (typeof r.kind !== 'string' || !(r.kind in KINDS)) return { ok: false, error: 'Type de retour inconnu.' };
  if (!isInt(r.chapter, 1, 99999)) return { ok: false, error: 'Chapitre invalide.' };
  const message = text(r.message, LIMITS.message);
  if (message.length < 3) return { ok: false, error: 'Décris le problème en quelques mots.' };

  const point = Array.isArray(r.point) && r.point.length === 2 && r.point.every(c => isInt(c, 0, 100000))
    ? [r.point[0], r.point[1]] as [number, number] : null;
  const imgs = r.images as Record<string, unknown> | null | undefined;
  const images = imgs && typeof imgs.en === 'string' && typeof imgs.fr === 'string'
    && IMAGE_PATH.test(imgs.en) && IMAGE_PATH.test(imgs.fr) ? { en: imgs.en, fr: imgs.fr } : null;

  return {
    ok: true,
    value: {
      kind: r.kind as Kind,
      chapter: r.chapter,
      page: isInt(r.page, 1, 9999) ? r.page : null,
      file: typeof r.file === 'string' && /^[\w-]{1,40}$/.test(r.file) ? r.file : null,
      point,
      images,
      message,
      proposal: r.kind === 'traduction' ? text(r.proposal, LIMITS.proposal) : '',
      contact: text(r.contact, LIMITS.contact).replace(/\s+/g, ' '),
      view: ['en', 'both', 'fr'].includes(r.view as string) ? (r.view as string) : '?',
      viewport: isInt(r.viewport, 1, 100000) ? r.viewport : 0,
    },
  };
}

// Bloc de code assez long pour contenir le texte tel quel : ni Markdown, ni @mention, ni lien actif.
export function fenced(s: string) {
  const longest = Math.max(0, ...(s.match(/`+/g) ?? []).map(m => m.length));
  const fence = '`'.repeat(Math.max(3, longest + 1));
  return `${fence}text\n${s}\n${fence}`;
}

const oneLine = (s: string, max: number) => {
  const flat = s.replace(/\s+/g, ' ').trim();
  return flat.length > max ? `${flat.slice(0, max - 1)}…` : flat;
};

export function where(f: Pick<Feedback, 'chapter' | 'page'>) {
  return f.page ? `Ch. ${f.chapter}, page ${f.page}` : `Ch. ${f.chapter}`;
}

export function buildIssue(f: Feedback, site: string) {
  const origin = site.replace(/\/+$/, '');
  const lines = [
    `**Type :** ${KINDS[f.kind].label}`,
    `**Emplacement :** [${where(f)}](${origin}/chapitre/${f.chapter}/)${f.file ? `, fichier \`${f.file}\`` : ''}`,
  ];
  if (f.point) lines.push(`**Endroit désigné :** \`{"point": [${f.point[0]}, ${f.point[1]}]}\``);
  if (f.images) lines.push(`**Planches :** [FR](${origin}${f.images.fr}) · [EN](${origin}${f.images.en})`);
  lines.push(`**Affichage :** ${f.view}${f.viewport ? `, ${f.viewport} px de large` : ''}`);
  // En code : pas de @mention ni de lien.
  if (f.contact) lines.push(`**Signé :** \`${f.contact.replace(/`/g, "'")}\``);

  const body = [
    lines.join('  \n'),
    `### Description\n\n${fenced(f.message)}`,
    f.proposal ? `### Proposition\n\n${fenced(f.proposal)}` : '',
    '<sub>Envoyé depuis le lecteur (formulaire « Signaler »).</sub>',
  ].filter(Boolean).join('\n\n');

  return {
    title: `[${where(f)}] ${KINDS[f.kind].label} : ${oneLine(f.message, 60)}`,
    body,
    labels: [...KINDS[f.kind].labels],
  };
}

// Repli sans serveur (GitHub Pages, panne, jeton absent) : formulaire GitHub pré-rempli.
export function fallbackUrl(f: Pick<Feedback, 'kind' | 'chapter' | 'page' | 'message' | 'point'>) {
  const base = `https://github.com/${REPO}`;
  if (f.kind === 'general') return `${base}/discussions`;
  const params = new URLSearchParams({
    template: 'erreur-traduction.yml',
    title: `[${where(f)}] ${KINDS[f.kind].label}`,
    chapitre: f.page ? `${f.chapter}, page ${f.page}` : String(f.chapter),
    contexte: [f.message, f.point ? `Endroit : {"point": [${f.point[0]}, ${f.point[1]}]}` : ''].filter(Boolean).join('\n\n'),
  });
  return `${base}/issues/new?${params}`;
}

// Point cliqué -> coordonnées dans la planche d’origine (attributs width/height de l’image).
export function pointIn(rect: { left: number; top: number; width: number; height: number }, size: [number, number], x: number, y: number): [number, number] {
  const clamp = (v: number, max: number) => Math.min(max, Math.max(0, Math.round(v)));
  return [
    clamp(((x - rect.left) / rect.width) * size[0], size[0]),
    clamp(((y - rect.top) / rect.height) * size[1], size[1]),
  ];
}
