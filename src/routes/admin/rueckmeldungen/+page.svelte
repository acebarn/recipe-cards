<script lang="ts">
  import { enhance } from "$app/forms";
  import type { ActionData, PageData } from "./$types";

  let { data, form }: { data: PageData; form: ActionData } = $props();

  const KAT: Record<string, string> = { bug: "🐞 Fehler", wunsch: "💡 Wunsch", lob: "💬 Rückmeldung" };
  const datum = (iso: string) =>
    new Date(iso).toLocaleDateString("de-DE", { day: "2-digit", month: "short", year: "numeric" });
  let offen = $derived(data.feedback.filter((f) => f.status === "neu").length);
</script>

<svelte:head><title>Rückmeldungen · SCHMACKOFATZ</title></svelte:head>

<p class="back"><a href="/einstellungen">← Einstellungen</a></p>
<h2 class="page-title">💬 Rückmeldungen</h2>
<p class="lead">Fehler, Wünsche und Lob, die über „Rückmeldung" in der App abgeschickt wurden.</p>

{#if form?.error}<p class="fehler">{form.error}</p>{/if}

<section class="panel">
  <h3>Eingang {#if offen}<span class="badge">{offen} offen</span>{/if}</h3>
  {#if data.feedback.length}
    <ul class="fbliste">
      {#each data.feedback as f (f.id)}
        <li class:erledigt={f.status === "erledigt"}>
          <div class="kopf">
            <span class="kat">{KAT[f.category] ?? f.category}</span>
            <span class="meta">{f.author ?? "unbekannt"} · {datum(f.createdAt)}</span>
            <form method="POST" action="?/erledigt" use:enhance>
              <input type="hidden" name="id" value={f.id} />
              <input type="hidden" name="zurueck" value={f.status === "erledigt" ? "1" : ""} />
              <button class="linkbtn" type="submit">
                {f.status === "erledigt" ? "wieder öffnen" : "erledigt"}
              </button>
            </form>
          </div>
          <p class="text">{f.message}</p>
          {#if f.page}<p class="meta">Seite: {f.page}</p>{/if}
        </li>
      {/each}
    </ul>
  {:else}
    <p class="leer">Noch keine Rückmeldungen.</p>
  {/if}
</section>

<style>
  .lead {
    color: var(--muted);
    margin: 0 0 1.4rem;
    max-width: 46rem;
  }
  .panel {
    background: #fff;
    border: 2.5px solid var(--ink);
    border-radius: var(--radius);
    box-shadow: 4px 4px 0 var(--ink);
    padding: 1rem 1.1rem;
    margin-bottom: 1.4rem;
  }
  h3 {
    margin: 0 0 0.8rem;
    text-transform: uppercase;
    letter-spacing: 0.03em;
    font-size: 0.9rem;
    display: flex;
    align-items: center;
    gap: 0.6rem;
  }
  .badge {
    background: var(--red);
    color: #fff;
    border-radius: 999px;
    padding: 0.1rem 0.55rem;
    font-size: 0.72rem;
  }
  .fbliste {
    list-style: none;
    margin: 0 0 0.9rem;
    padding: 0;
    display: flex;
    flex-direction: column;
    gap: 0.5rem;
  }
  .meta {
    color: var(--muted);
    font-size: 0.78rem;
  }
  .fbliste li {
    border: 2px solid var(--ink);
    border-radius: var(--radius);
    padding: 0.6rem 0.75rem;
  }
  .fbliste li.erledigt {
    opacity: 0.55;
  }
  .kopf {
    display: flex;
    align-items: baseline;
    gap: 0.6rem;
    flex-wrap: wrap;
    margin-bottom: 0.35rem;
  }
  .kat {
    font-weight: 700;
  }
  .kopf form {
    margin-left: auto;
  }
  .text {
    margin: 0;
    white-space: pre-wrap;
  }
  .linkbtn {
    background: none;
    border: none;
    padding: 0;
    font: inherit;
    font-size: 0.78rem;
    color: var(--muted);
    text-decoration: underline;
    cursor: pointer;
  }
  .fehler {
    border: 2.5px solid var(--red);
    border-radius: var(--radius);
    padding: 0.5rem 0.7rem;
    font-weight: 600;
  }
  .leer {
    color: var(--muted);
    font-size: 0.85rem;
  }
</style>
