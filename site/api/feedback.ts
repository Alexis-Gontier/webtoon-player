// POST /api/feedback : un retour du lecteur devient une issue GitHub.
// Fonction Vercel à part du site (qui reste statique). Variables d’environnement Vercel :
//   FEEDBACK_GITHUB_TOKEN  jeton fine-grained limité au dépôt, permission Issues: Read and write
//   FEEDBACK_REPO          facultatif, « propriétaire/dépôt » (par défaut celui du site)
import { buildIssue, MIN_ELAPSED_MS, REPO, validate } from '../src/lib/feedback';

// Edge : regroupé par esbuild avec src/lib/feedback.ts.
export const config = { runtime: 'edge' };

const MAX_BYTES = 8_000;
// Limite par IP, par instance (mémoire non partagée) : un frein, pas une garantie.
const WINDOW_MS = 10 * 60_000, MAX_PER_WINDOW = 5;
const hits = new Map<string, number[]>();

const json = (status: number, data: object) =>
  new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' } });

function limited(ip: string, now = Date.now()) {
  const recent = (hits.get(ip) ?? []).filter(t => now - t < WINDOW_MS);
  if (hits.size > 5_000) hits.clear();
  hits.set(ip, [...recent, now]);
  return recent.length >= MAX_PER_WINDOW;
}

export default async function handler(request: Request) {
  if (request.method !== 'POST') return json(405, { error: 'Méthode non autorisée.' });

  const url = new URL(request.url);
  const origin = request.headers.get('origin');
  if (!origin || new URL(origin).host !== url.host) return json(403, { error: 'Origine refusée.' });

  const raw = await request.text();
  if (raw.length > MAX_BYTES) return json(413, { error: 'Message trop long.' });
  let payload: Record<string, unknown>;
  try { payload = JSON.parse(raw); } catch { return json(400, { error: 'Requête invalide.' }); }

  // Robot (champ piège rempli ou envoi instantané) : réponse normale, rien n’est créé.
  if (payload.website || typeof payload.elapsed !== 'number' || payload.elapsed < MIN_ELAPSED_MS) return json(200, { url: null });

  const ip = request.headers.get('x-real-ip') ?? request.headers.get('x-forwarded-for')?.split(',')[0].trim() ?? '?';
  if (limited(ip)) return json(429, { error: 'Trop de retours d’un coup : réessaie dans quelques minutes.' });

  const check = validate(payload);
  if (!check.ok) return json(400, { error: check.error });

  const token = process.env.FEEDBACK_GITHUB_TOKEN;
  if (!token) return json(503, { error: 'Envoi indisponible pour le moment.' });

  const res = await fetch(`https://api.github.com/repos/${process.env.FEEDBACK_REPO || REPO}/issues`, {
    method: 'POST',
    headers: {
      authorization: `Bearer ${token}`,
      accept: 'application/vnd.github+json',
      'x-github-api-version': '2022-11-28',
      'user-agent': 'player-fr-feedback',
      'content-type': 'application/json',
    },
    body: JSON.stringify(buildIssue(check.value, url.origin)),
  });
  if (!res.ok) {
    console.error('GitHub', res.status, await res.text());
    return json(502, { error: 'GitHub n’a pas accepté le retour.' });
  }
  const issue = await res.json() as { html_url: string };
  return json(201, { url: issue.html_url });
}
