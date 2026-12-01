<script lang="ts">
  import { fallbackUrl, KINDS, LIMITS, pointIn, where, type Kind, type Payload } from '../lib/feedback';
  import { withBase } from '../lib/urls';

  interface Props { chapter: number; page: number; view: string }
  let { chapter, page, view }: Props = $props();

  type Spot = { page: number; point: [number, number]; img: HTMLImageElement };
  type Status =
    | { state: 'idle' } | { state: 'sending' } | { state: 'done'; url: string | null }
    | { state: 'error'; message: string } | { state: 'fallback'; url: string };

  const root = document.documentElement;
  let dialog = $state<HTMLDialogElement>();
  let canvas = $state<HTMLCanvasElement>();
  let kind = $state<Kind>('traduction');
  let message = $state('');
  let proposal = $state('');
  let contact = $state('');
  let website = $state(''); // champ piège, invisible pour les humains
  let spot = $state<Spot | null>(null);
  let picking = $state(false);
  let status = $state<Status>({ state: 'idle' });
  let openedAt = 0;

  const placed = $derived(kind !== 'general');
  const pageImg = (lang: 'en' | 'fr', p: number) => document.querySelector<HTMLImageElement>(`#strip img.${lang}[data-page="${p}"]`);
  // Chemin d’une planche servie par le site lui-même (pas de CDN) : seul format accepté par l’API.
  const sameOrigin = (img: HTMLImageElement | null) => {
    if (!img) return null;
    const u = new URL(img.currentSrc || img.src);
    return u.origin === location.origin ? u.pathname : null;
  };

  export function open() {
    if (status.state === 'done') reset();
    if (!openedAt) openedAt = Date.now();
    dialog?.showModal();
  }

  function reset() {
    message = proposal = website = '';
    spot = null;
    status = { state: 'idle' };
    openedAt = 0;
  }

  function startPick() {
    dialog?.close();
    picking = true;
    root.dataset.picking = 'on';
  }

  function endPick() {
    picking = false;
    delete root.dataset.picking;
    dialog?.showModal();
  }

  // Pendant la désignation, le premier clic sur une planche donne la page et le point.
  $effect(() => {
    if (!picking) return;
    const onClick = (e: MouseEvent) => {
      const img = (e.target as Element).closest<HTMLImageElement>('#strip img');
      if (!img) return;
      e.preventDefault();
      e.stopPropagation();
      const size: [number, number] = [Number(img.getAttribute('width')), Number(img.getAttribute('height'))];
      spot = { page: Number(img.dataset.page), point: pointIn(img.getBoundingClientRect(), size, e.clientX, e.clientY), img };
      endPick();
    };
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') endPick(); };
    document.addEventListener('click', onClick, true);
    window.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('click', onClick, true);
      window.removeEventListener('keydown', onKey);
    };
  });

  // Aperçu : toute la largeur de la planche autour du point, avec un repère.
  $effect(() => {
    if (!spot || !canvas) return;
    const { img, point } = spot;
    const ctx = canvas.getContext('2d');
    if (!ctx || !img.complete || !img.naturalWidth) return;
    const scale = img.naturalWidth / Number(img.getAttribute('width'));
    const sw = img.naturalWidth, sh = Math.min(img.naturalHeight, sw * (canvas.height / canvas.width));
    const sy = Math.min(Math.max(0, point[1] * scale - sh / 2), img.naturalHeight - sh);
    ctx.drawImage(img, 0, sy, sw, sh, 0, 0, canvas.width, canvas.height);
    const k = canvas.width / sw;
    ctx.lineWidth = 4;
    ctx.strokeStyle = '#ff3b6b';
    ctx.beginPath();
    ctx.arc(point[0] * scale * k, (point[1] * scale - sy) * k, 22, 0, Math.PI * 2);
    ctx.stroke();
  });

  async function submit(e: SubmitEvent) {
    e.preventDefault();
    const p = (placed && spot?.page) || page;
    const fr = pageImg('fr', p), en = pageImg('en', p);
    const frPath = sameOrigin(fr), enPath = sameOrigin(en);
    const payload: Payload = {
      kind, chapter, page: p,
      file: fr?.dataset.file ?? null,
      point: placed && spot ? spot.point : null,
      images: frPath && enPath ? { fr: frPath, en: enPath } : null,
      message, proposal: kind === 'traduction' ? proposal : '', contact,
      view, viewport: innerWidth, website, elapsed: Date.now() - openedAt,
    };
    const fallback = { state: 'fallback', url: fallbackUrl(payload) } as const;
    status = { state: 'sending' };
    try {
      const res = await fetch(withBase('/api/feedback'), {
        method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(payload),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok) status = { state: 'done', url: data.url ?? null };
      else if ([400, 413, 429].includes(res.status) && data.error) status = { state: 'error', message: data.error };
      else status = fallback; // pas d’API (GitHub Pages, dev local), jeton absent, GitHub en panne
    } catch {
      status = fallback;
    }
  }
</script>

<button type="button" class="fb-btn" aria-label="Signaler un problème" title="Signaler un problème (S)" onclick={open}>
  <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path d="M5 21V4h11l-1.5 4L16 12H5" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" /></svg>
  <span>Signaler</span>
</button>

{#if picking}
  <div class="fb-pick" role="status">
    <span>Touche l’endroit du problème sur une planche</span>
    <button type="button" class="end-btn" onclick={endPick}>Annuler</button>
  </div>
{/if}

<dialog class="feedback" bind:this={dialog} aria-labelledby="fb-title" onclick={e => { if (e.target === dialog) dialog?.close(); }}>
  {#if status.state === 'done'}
    <h2 id="fb-title">Merci !</h2>
    <p class="fb-note">Ton retour est arrivé. Il sera pris en compte au prochain passage sur le chapitre.</p>
    <div class="fb-actions">
      {#if status.url}<a class="end-btn" href={status.url} target="_blank" rel="noopener">Suivre sur GitHub</a>{/if}
      <button type="button" class="end-btn primary" onclick={() => { dialog?.close(); reset(); }}>Fermer</button>
    </div>
  {:else}
    <form onsubmit={submit}>
      <h2 id="fb-title">Signaler</h2>
      <fieldset class="fb-kinds">
        <legend class="fb-label">Type</legend>
        {#each Object.entries(KINDS) as [id, k] (id)}
          <label class:active={kind === id}>
            <input type="radio" name="kind" value={id} bind:group={kind} />
            <b>{k.label}</b><small>{k.hint}</small>
          </label>
        {/each}
      </fieldset>

      {#if placed}
        <div class="fb-spot">
          {#if spot}
            <canvas bind:this={canvas} width="640" height="240" aria-hidden="true"></canvas>
            <span>{where({ chapter, page: spot.page })} · endroit désigné</span>
          {:else}
            <span>{where({ chapter, page })} (page affichée)</span>
          {/if}
          <button type="button" class="end-btn" onclick={startPick}>{spot ? 'Changer' : 'Désigner la bulle'}</button>
        </div>
      {/if}

      <label class="fb-label" for="fb-message">{placed ? 'Ce qui ne va pas' : 'Ton message'}</label>
      <textarea id="fb-message" bind:value={message} required minlength="3" maxlength={LIMITS.message} rows="3"
        placeholder={kind === 'clean' ? 'Texte anglais visible derrière la bulle…' : kind === 'traduction' ? 'Contresens, faute, texte qui déborde…' : ''}></textarea>

      {#if kind === 'traduction'}
        <label class="fb-label" for="fb-proposal">Ta proposition <small>(facultatif)</small></label>
        <textarea id="fb-proposal" bind:value={proposal} maxlength={LIMITS.proposal} rows="2"
          placeholder="UNNAME, PLAYER(S), RANKER et UNRANKER restent en anglais."></textarea>
      {/if}

      <label class="fb-label" for="fb-contact">Pseudo <small>(facultatif, public sur GitHub)</small></label>
      <input id="fb-contact" bind:value={contact} maxlength={LIMITS.contact} autocomplete="nickname" />
      <input class="fb-trap" name="website" bind:value={website} tabindex="-1" autocomplete="off" aria-hidden="true" />

      {#if status.state === 'error'}<p class="fb-error" role="alert">{status.message}</p>{/if}
      {#if status.state === 'fallback'}
        <p class="fb-error" role="alert">
          L’envoi direct ne marche pas pour le moment.
          <a href={status.url} target="_blank" rel="noopener">Continuer sur GitHub</a> (texte pré-rempli).
        </p>
      {/if}

      <div class="fb-actions">
        <button type="button" class="end-btn" onclick={() => dialog?.close()}>Annuler</button>
        <button type="submit" class="end-btn primary" disabled={status.state === 'sending'}>
          {status.state === 'sending' ? 'Envoi…' : 'Envoyer'}
        </button>
      </div>
    </form>
  {/if}
</dialog>
