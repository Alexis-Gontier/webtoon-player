import { describe, expect, it } from 'vitest';
import { buildIssue, fallbackUrl, fenced, pointIn, validate, type Feedback } from '../../src/lib/feedback';

const base = { kind: 'traduction', chapter: 231, page: 4, message: 'Contresens sur la bulle' };
const valid = (raw: object) => {
  const r = validate(raw);
  if (!r.ok) throw new Error(r.error);
  return r.value;
};

describe('validate', () => {
  it('accepte un retour minimal et complète les champs', () => {
    expect(valid(base)).toMatchObject({ kind: 'traduction', chapter: 231, page: 4, point: null, images: null, view: '?' });
  });
  it('refuse type inconnu, chapitre absent, message vide', () => {
    expect(validate({ ...base, kind: 'spam' }).ok).toBe(false);
    expect(validate({ ...base, chapter: '231' }).ok).toBe(false);
    expect(validate({ ...base, message: '  ' }).ok).toBe(false);
    expect(validate(null).ok).toBe(false);
  });
  it('tronque les textes trop longs', () => {
    expect(valid({ ...base, message: 'x'.repeat(5000) }).message).toHaveLength(2000);
  });
  it('ne garde la proposition que pour la traduction', () => {
    expect(valid({ ...base, proposal: 'Mieux' }).proposal).toBe('Mieux');
    expect(valid({ ...base, kind: 'clean', proposal: 'Mieux' }).proposal).toBe('');
  });
  it('point : deux entiers positifs, sinon ignoré', () => {
    expect(valid({ ...base, point: [120, 4300] }).point).toEqual([120, 4300]);
    expect(valid({ ...base, point: [1.5, 2] }).point).toBeNull();
    expect(valid({ ...base, point: [-1, 2] }).point).toBeNull();
  });
  it('planches : chemins du site uniquement', () => {
    const images = { fr: '/chapters_web/fr/chapter-231/004.webp', en: '/chapters_web/en/chapter-231/004.jpg' };
    expect(valid({ ...base, images }).images).toEqual(images);
    expect(valid({ ...base, images: { ...images, fr: 'https://evil.example/x.webp' } }).images).toBeNull();
    expect(valid({ ...base, images: { ...images, fr: '/chapters_fr/chapter-1/../../etc/passwd' } }).images).toBeNull();
  });
});

describe('fenced', () => {
  it('neutralise Markdown et mentions dans un bloc de code', () => expect(fenced('@alexis **gras**')).toBe('```text\n@alexis **gras**\n```'));
  it('allonge la clôture si le texte contient des backticks', () => expect(fenced('a ```` b').startsWith('`````text\n')).toBe(true));
});

describe('buildIssue', () => {
  const f: Feedback = {
    ...valid({ ...base, point: [120, 4300], proposal: 'Autre phrase', contact: '@quelqu`un', view: 'fr', viewport: 390, file: '004' }),
    images: { fr: '/chapters_web/fr/chapter-231/004.webp', en: '/chapters_web/en/chapter-231/004.webp' },
  };
  const issue = buildIssue(f, 'https://player-fr.vercel.app/');
  it('titre court avec emplacement et type', () => expect(issue.title).toBe('[Ch. 231, page 4] Traduction : Contresens sur la bulle'));
  it('labels du type', () => expect(issue.labels).toEqual(['traduction', 'retour-lecteur']));
  it('corps : point au format des txt, liens absolus, textes en bloc', () => {
    expect(issue.body).toContain('`{"point": [120, 4300]}`');
    expect(issue.body).toContain('[Ch. 231, page 4](https://player-fr.vercel.app/chapitre/231/), fichier `004`');
    expect(issue.body).toContain('[FR](https://player-fr.vercel.app/chapters_web/fr/chapter-231/004.webp)');
    expect(issue.body).toContain('```text\nAutre phrase\n```');
    expect(issue.body).toContain("**Signé :** `@quelqu'un`");
  });
  it('titre tronqué sur une ligne', () => {
    const long = buildIssue({ ...f, message: 'mot\n'.repeat(40) }, 'https://x.example');
    expect(long.title).not.toContain('\n');
    expect(long.title.endsWith('…')).toBe(true);
  });
});

describe('fallbackUrl', () => {
  it('traduction et clean : formulaire pré-rempli', () => {
    const url = new URL(fallbackUrl({ kind: 'clean', chapter: 231, page: 4, message: 'Tache', point: [1, 2] }));
    expect(url.pathname).toBe('/Alexis-Gontier/webtoon-player/issues/new');
    expect(url.searchParams.get('chapitre')).toBe('231, page 4');
    expect(url.searchParams.get('contexte')).toContain('{"point": [1, 2]}');
  });
  it('retour général : discussions', () =>
    expect(fallbackUrl({ kind: 'general', chapter: 1, page: null, message: 'x', point: null })).toMatch(/\/discussions$/));
});

describe('pointIn', () => {
  it('ramène le clic à la taille de la planche d’origine', () =>
    expect(pointIn({ left: 10, top: -1000, width: 400, height: 7500 }, [800, 15000], 210, 500)).toEqual([400, 3000]));
  it('reste dans la planche', () =>
    expect(pointIn({ left: 0, top: 0, width: 400, height: 400 }, [800, 800], 500, -5)).toEqual([800, 0]));
});
