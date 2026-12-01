// Retours des lecteurs : motifs, validation et mise en forme en issue GitHub.
// Partagé par le lecteur (navigateur) et la fonction Vercel api/feedback.ts : pas d’import Astro ici.

export const REPO = 'Alexis-Gontier/webtoon-player';

export const KINDS = {
  traduction: { label: 'Traduction', labels: ['traduction', 'retour-lecteur'] },
  clean: { label: 'Clean et lettrage', labels: ['clean', 'retour-lecteur'] },
  general: { label: 'Chapitre ou site', labels: ['retour-lecteur'] },
} as const;
export type Kind = keyof typeof KINDS;

// Motifs en un clic. pick : on désigne la bulle sur la planche. text : message requis
// ('required'), message ou proposition ('either'), ou facultatif (motif + bulle suffisent).
type Reason = { kind: Kind; label: string; pick: boolean; text?: 'required' | 'either'; labels?: readonly string[] };
export const REASONS = {
  sens: { kind: 'traduction', label: 'Contresens ou formulation', pick: true, text: 'either' },
  faute: { kind: 'traduction', label: 'Faute ou typographie', pick: true },
  oubli: { kind: 'traduction', label: 'Bulle non traduite', pick: true },
  anglais: { kind: 'clean', label: 'Anglais encore visible', pick: true },
  effacement: { kind: 'clean', label: 'Effacement raté, tache', pick: true },
  lettrage: { kind: 'clean', label: 'Texte qui déborde ou illisible', pick: true },
  pages: { kind: 'general', label: 'Page manquante, en double ou dans le désordre', pick: false },
  image: { kind: 'general', label: 'Image cassée ou floue', pick: false },
  site: { kind: 'general', label: 'Bug du site', pick: false, text: 'required', labels: ['bug', 'site'] },
  autre: { kind: 'general', label: 'Idée ou autre message', pick: false, text: 'required' },
} as const satisfies Record<string, Reason>;
export type ReasonId = keyof typeof REASONS;
const reasonOf = (id: ReasonId): Reason => REASONS[id];

export const LIMITS = { message: 2000, proposal: 1000, contact: 80, ua: 200 } as const;
// En dessous, l’envoi vient presque sûrement d’un robot (formulaire rempli d’un coup).
export const MIN_ELAPSED_MS = 3000;

export interface Feedback {
  reason: ReasonId;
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
  ua: string;
}

// Charge utile envoyée par le lecteur (le type se déduit du motif) + champ piège + temps passé dans le formulaire.
export type Payload = Omit<Feedback, 'kind'> & { website: string; elapsed: number };

type Check = { ok: true; value: Feedback } | { ok: false; error: string };

const isInt = (v: unknown, min: number, max: number): v is number =>
  Number.isInteger(v) && (v as number) >= min && (v as number) <= max;
const text = (v: unknown, max: number) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
// Planches du site seulement (même origine) : chapters_web/fr/chapter-231/004.webp ou chapters_fr/chapter-231/004.png.
const IMAGE_PATH = /^\/(?:[\w-]+\/)*chapters_(?:web\/)?(?:en|fr)\/chapter-\d+\/[\w-]+\.(?:webp|png|jpe?g)$/;

// Message manquant pour ce motif, ou null si le texte saisi suffit.
export function missingText(id: ReasonId, message: string, proposal: string) {
  const need = reasonOf(id).text;
  if (need === 'required' && message.trim().length < 3) return 'Décris le problème en quelques mots.';
  if (need === 'either' && message.trim().length < 3 && proposal.trim().length < 3) return 'Explique le problème ou propose une traduction.';
  return null;
}

export function validate(raw: unknown): Check {
  if (typeof raw !== 'object' || raw === null) return { ok: false, error: 'Requête invalide.' };
  const r = raw as Record<string, unknown>;
  if (typeof r.reason !== 'string' || !Object.hasOwn(REASONS, r.reason)) return { ok: false, error: 'Motif inconnu.' };
  const reason = r.reason as ReasonId;
  const kind = reasonOf(reason).kind;
  if (!isInt(r.chapter, 1, 99999)) return { ok: false, error: 'Chapitre invalide.' };
  const message = text(r.message, LIMITS.message);
  const proposal = kind === 'traduction' ? text(r.proposal, LIMITS.proposal) : '';
  const missing = missingText(reason, message, proposal);
  if (missing) return { ok: false, error: missing };

  const point = Array.isArray(r.point) && r.point.length === 2 && r.point.every(c => isInt(c, 0, 100000))
    ? [r.point[0], r.point[1]] as [number, number] : null;
  const imgs = r.images as Record<string, unknown> | null | undefined;
  const images = imgs && typeof imgs.en === 'string' && typeof imgs.fr === 'string'
    && IMAGE_PATH.test(imgs.en) && IMAGE_PATH.test(imgs.fr) ? { en: imgs.en, fr: imgs.fr } : null;

  return {
    ok: true,
    value: {
      reason,
      kind,
      chapter: r.chapter,
      page: isInt(r.page, 1, 9999) ? r.page : null,
      file: typeof r.file === 'string' && /^[\w-]{1,40}$/.test(r.file) ? r.file : null,
      point,
      images,
      message,
      proposal,
      contact: text(r.contact, LIMITS.contact).replace(/\s+/g, ' '),
      view: ['en', 'both', 'fr'].includes(r.view as string) ? (r.view as string) : '?',
      viewport: isInt(r.viewport, 1, 100000) ? r.viewport : 0,
      ua: text(r.ua, LIMITS.ua).replace(/\s+/g, ' '),
    },
  };
}

// Bloc de code assez long pour contenir le texte tel quel : ni Markdown, ni @mention, ni lien actif.
export function fenced(s: string) {
  const longest = Math.max(0, ...(s.match(/`+/g) ?? []).map(m => m.length));
  const fence = '`'.repeat(Math.max(3, longest + 1));
  return `${fence}text\n${s}\n${fence}`;
}
// Texte court sur une ligne, en code : pas de @mention ni de lien.
const code = (s: string) => `\`${s.replace(/`/g, "'")}\``;

const oneLine = (s: string, max: number) => {
  const flat = s.replace(/\s+/g, ' ').trim();
  return flat.length > max ? `${flat.slice(0, max - 1)}…` : flat;
};

export function where(f: Pick<Feedback, 'chapter' | 'page'>) {
  return f.page ? `Ch. ${f.chapter}, page ${f.page}` : `Ch. ${f.chapter}`;
}

export function buildIssue(f: Feedback, site: string) {
  const origin = site.replace(/\/+$/, '');
  const reason = reasonOf(f.reason);
  const lines = [
    `**Motif :** ${KINDS[f.kind].label} · ${reason.label}`,
    `**Emplacement :** [${where(f)}](${origin}/chapitre/${f.chapter}/)${f.file ? `, fichier \`${f.file}\`` : ''}`,
  ];
  if (f.point) lines.push(`**Endroit désigné :** \`{"point": [${f.point[0]}, ${f.point[1]}]}\``);
  if (f.images) lines.push(`**Planches :** [FR](${origin}${f.images.fr}) · [EN](${origin}${f.images.en})`);
  lines.push(`**Affichage :** ${f.view}${f.viewport ? `, ${f.viewport} px de large` : ''}`);
  if (f.ua) lines.push(`**Navigateur :** ${code(f.ua)}`);
  if (f.contact) lines.push(`**Signé :** ${code(f.contact)}`);

  const body = [
    lines.join('  \n'),
    f.message ? `### Description\n\n${fenced(f.message)}` : '',
    f.proposal ? `### Proposition\n\n${fenced(f.proposal)}` : '',
    '<sub>Envoyé depuis le lecteur (bouton « Signaler »).</sub>',
  ].filter(Boolean).join('\n\n');

  const detail = oneLine(f.message || f.proposal, 60);
  return {
    title: `[${where(f)}] ${reason.label}${detail ? ` : ${detail}` : ''}`,
    body,
    labels: [...new Set([...KINDS[f.kind].labels, ...(reason.labels ?? [])])],
  };
}

// Repli sans serveur (GitHub Pages, panne, jeton absent) : formulaire GitHub pré-rempli.
export function fallbackUrl(f: Pick<Feedback, 'reason' | 'chapter' | 'page' | 'message' | 'point'>) {
  const base = `https://github.com/${REPO}`;
  const reason = reasonOf(f.reason);
  if (reason.kind === 'general') return `${base}/discussions`;
  const params = new URLSearchParams({
    template: 'erreur-traduction.yml',
    title: `[${where(f)}] ${reason.label}`,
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
