<script lang="ts">
  import { fallbackUrl, KINDS, LIMITS, missingText, pointIn, REASONS, where, type Kind, type Payload, type ReasonId } from '../lib/feedback';
  import { withBase } from '../lib/urls';

  interface Props { chapter: number; page: number; view: string }
  let { chapter, page, view }: Props = $props();

  // Parcours : motif (un clic) -> bulle désignée sur la planche si le motif le demande -> formulaire court.
  type Step = 'reasons' | 'picking' | 'form' | 'done';
  type Spot = { page: number; point: [number, number]; img: HTMLImageElement };
  type Status = { state: 'idle' | 'sending' } | { state: 'error'; message: string } | { state: 'fallback'; url: string };

  const root = document.documentElement;
  const groups = (Object.keys(KINDS) as Kind[]).map(kind => ({
    kind, label: KINDS[kind].label,
    reasons: (Object.keys(REASONS) as ReasonId[]).filter(id => REASONS[id].kind === kind),
  }));

  let dialog = $state<HTMLDialogElement>();
  let canvas = $state<HTMLCanvasElement>();
  let step = $state<Step>('reasons');
  let reason = $state<ReasonId | null>(null);
  let spot = $state<Spot | null>(null);
  let message = $state('');
  let proposal = $state('');
  let contact = $state('');
  let website = $state(''); // champ piège, invisible pour les humains
  let status = $state<Status>({ state: 'idle' });
  let issueUrl = $state<string | null>(null);
  let openedAt = 0;

  const current = $derived(reason ? REASONS[reason] : null);
  const textRequired = $derived(current && 'text' in current && current.text === 'required');

  export function open() {
    if (step === 'done') reset();
    if (!openedAt) openedAt = Date.now();
    if (step === 'picking') return;
    dialog?.showModal();
  }

  function reset() {
    step = 'reasons';
    reason = spot = issueUrl = null;
    message = proposal = website = '';
    status = { state: 'idle' };
    openedAt = 0;
  }

  function choose(id: ReasonId) {
    reason = id;
    status = { state: 'idle' };
    if (REASONS[id].pick && !spot) startPick();
    else step = 'form';
  }

  function startPick() {
    dialog?.close();
    step = 'picking';
    root.dataset.picking = 'on';
  }

  // Fin de la désignation : vers le formulaire (bulle désignée ou « pas de bulle précise ») ou retour aux motifs.
  function endPick(to: 'form' | 'reasons') {
    delete root.dataset.picking;
    step = to;
    dialog?.showModal();
  }

  // Entrées hors du lecteur Svelte (fin de chapitre) : tout élément [data-feedback] ouvre le parcours.
  $effect(() => {
    const onClick = (e: MouseEvent) => {
      if ((e.target as Element).closest('[data-feedback]')) { e.preventDefault(); open(); }
    };
    document.addEventListener('click', onClick);
    return () => document.removeEventListener('click', onClick);
  });

  // Pendant la désignation, le premier clic sur une planche donne la page et le point.
  $effect(() => {
    if (step !== 'picking') return;
    const onClick = (e: MouseEvent) => {
      const img = (e.target as Element).closest<HTMLImageElement>('#strip img');
      if (!img) return;
      e.preventDefault();
      e.stopPropagation();
      const size: [number, number] = [Number(img.getAttribute('width')), Number(img.getAttribute('height'))];
      spot = { page: Number(img.dataset.page), point: pointIn(img.getBoundingClientRect(), size, e.clientX, e.clientY), img };
      endPick('form');
    };
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') endPick('reasons'); };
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
    ctx.lineWidth = 5;
    ctx.strokeStyle = '#ff3b6b';
    ctx.beginPath();
    ctx.arc(point[0] * scale * k, (point[1] * scale - sy) * k, 24, 0, Math.PI * 2);
    ctx.stroke();
  });

  const pageImg = (lang: 'en' | 'fr', p: number) => document.querySelector<HTMLImageElement>(`#strip img.${lang}[data-page="${p}"]`);
  // Chemin d’une planche servie par le site lui-même (pas de CDN) : seul format accepté par l’API.
  const sameOrigin = (img: HTMLImageElement | null) => {
    if (!img) return null;
    const u = new URL(img.currentSrc || img.src);
    return u.origin === location.origin ? u.pathname : null;
  };

  async function submit(e: SubmitEvent) {
    e.preventDefault();
    if (!reason) return;
    const missing = missingText(reason, message, proposal);
    if (missing) { status = { state: 'error', message: missing }; return; }
    const p = spot?.page ?? page;
    const fr = pageImg('fr', p), en = pageImg('en', p);
    const frPath = sameOrigin(fr), enPath = sameOrigin(en);
    const payload: Payload = {
      reason, chapter, page: p,
      file: fr?.dataset.file ?? null,
      point: spot?.point ?? null,
      images: frPath && enPath ? { fr: frPath, en: enPath } : null,
      message, proposal: REASONS[reason].kind === 'traduction' ? proposal : '', contact,
      view, viewport: innerWidth, ua: navigator.userAgent, website, elapsed: Date.now() - openedAt,
    };
    const fallback = { state: 'fallback', url: fallbackUrl(payload) } as const;
    status = { state: 'sending' };
    try {
      const res = await fetch(withBase('/api/feedback'), {
        method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(payload),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok) { issueUrl = data.url ?? null; step = 'done'; status = { state: 'idle' }; }
      else if ([400, 413, 429].includes(res.status) && data.error) status = { state: 'error', message: data.error };
      else status = fallback; // pas d’API (GitHub Pages, dev local), jeton absent, GitHub en panne
    } catch {
      status = fallback;
    }
  }
</script>

<button type="button" class="fb-btn" aria-label="Signaler un problème" title="Signaler une erreur de traduction, de clean ou autre (S)" onclick={open}>
  <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path d="M5 21V4h11l-1.5 4L16 12H5" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" /></svg>
</button>

{#if step === 'picking'}
  <div class="fb-pick" role="status">
    <span><b>Touche la bulle concernée</b> sur une planche</span>
    <span class="fb-pick-actions">
      <button type="button" class="end-btn" onclick={() => endPick('form')}>Pas de bulle précise</button>
      <button type="button" class="end-btn" onclick={() => endPick('reasons')}>Retour</button>
    </span>
  </div>
{/if}

<dialog class="feedback" bind:this={dialog} aria-labelledby="fb-title" onclick={e => { if (e.target === dialog) dialog?.close(); }}>
  {#if step === 'done'}
    <h2 id="fb-title">Merci !</h2>
    <p class="fb-note">Ton signalement est arrivé. Il sera corrigé au prochain passage sur le chapitre.</p>
    <div class="fb-actions">
      {#if issueUrl}<a class="end-btn" href={issueUrl} target="_blank" rel="noopener">Suivre sur GitHub</a>{/if}
      <button type="button" class="end-btn primary" onclick={() => { dialog?.close(); reset(); }}>Fermer</button>
    </div>
  {:else if step === 'reasons' || !reason || !current}
    <h2 id="fb-title">Qu’est-ce qui ne va pas ?</h2>
    <p class="fb-note">Chapitre {chapter}. Choisis un motif, tu pourras ensuite montrer la bulle.</p>
    {#each groups as g (g.kind)}
      <section class="fb-group" aria-labelledby="fb-g-{g.kind}">
        <h3 id="fb-g-{g.kind}">{g.label}</h3>
        <div class="fb-chips">
          {#each g.reasons as id (id)}
            <button type="button" class="fb-chip" aria-pressed={reason === id} onclick={() => choose(id)}>{REASONS[id].label}</button>
          {/each}
        </div>
      </section>
    {/each}
    <div class="fb-actions">
      <button type="button" class="end-btn" onclick={() => dialog?.close()}>Annuler</button>
    </div>
  {:else}
    <form onsubmit={submit} novalidate>
      <h2 id="fb-title">Signaler</h2>
      <div class="fb-reason">
        <span><small>{KINDS[current.kind].label}</small>{current.label}</span>
        <button type="button" class="fb-link" onclick={() => (step = 'reasons')}>Changer</button>
      </div>

      {#if current.pick || spot}
        <div class="fb-spot">
          {#if spot}
            <canvas bind:this={canvas} width="640" height="240" aria-label="Aperçu de l’endroit désigné"></canvas>
            <span>{where({ chapter, page: spot.page })} · endroit désigné</span>
          {:else}
            <span>{where({ chapter, page })} · aucune bulle désignée</span>
          {/if}
          <button type="button" class="fb-link" onclick={startPick}>{spot ? 'Changer l’endroit' : 'Désigner la bulle'}</button>
        </div>
      {:else}
        <p class="fb-note fb-where">{where({ chapter, page })} (page affichée)</p>
      {/if}

      <label class="fb-label" for="fb-message">
        {current.kind === 'general' ? 'Ton message' : 'Ce qui ne va pas'}
        {#if !textRequired}<small>(facultatif)</small>{/if}
      </label>
      <textarea id="fb-message" bind:value={message} maxlength={LIMITS.message} rows="3"
        placeholder={current.kind === 'traduction' ? 'Le texte actuel et pourquoi il ne va pas…' : current.kind === 'clean' ? 'Ce qu’on voit encore…' : ''}></textarea>

      {#if current.kind === 'traduction'}
        <label class="fb-label" for="fb-proposal">Ta proposition <small>(facultatif)</small></label>
        <textarea id="fb-proposal" bind:value={proposal} maxlength={LIMITS.proposal} rows="2"
          placeholder="UNNAME, PLAYER(S), RANKER et UNRANKER restent en anglais."></textarea>
      {/if}

      <label class="fb-label" for="fb-contact">Pseudo <small>(facultatif, public sur GitHub)</small></label>
      <input id="fb-contact" bind:value={contact} maxlength={LIMITS.contact} autocomplete="nickname" />
      <input class="fb-trap" name="website" bind:value={website} tabindex="-1" autocomplete="off" aria-hidden="true" />

      <p class="fb-privacy">
        Ton signalement sera <b>public sur GitHub</b> avec la page, ton navigateur et ton pseudo s’il y en a un.
        <a href={withBase('/confidentialite/')} target="_blank" rel="noopener">Confidentialité</a>
      </p>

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
