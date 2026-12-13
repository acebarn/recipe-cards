<script lang="ts">
  import { enhance } from "$app/forms";
  import type { ActionData, PageData } from "./$types";

  let { data, form }: { data: PageData; form: ActionData } = $props();

  const statusLabel: Record<string, string> = {
    approved: "aktiv",
    invited: "aktiv",
    blocked: "gesperrt",
  };

  const confirmDelete = (name: string) => (e: SubmitEvent) => {
    if (!confirm(`„${name}" wirklich löschen? Ihre Rezepte bleiben (ohne Eigentümer) erhalten. Meldet sie sich wieder mit Home Assistant an, bekommt sie ein neues, leeres Konto — zum Aussperren lieber „Sperren".`)) {
      e.preventDefault();
    }
  };
</script>

<svelte:head><title>Mitglieder</title></svelte:head>

<p class="back"><a href="/">← Übersicht</a></p>
<h2 class="page-title">Mitglieder</h2>

{#if form?.error}<p class="msg err">{form.error}</p>{/if}
{#if form?.ok}<p class="msg ok">{form.ok}</p>{/if}

<p class="lead">
  Zugang hat jedes Home-Assistant-Konto dieses Haushalts; Admin ist, wer in Home Assistant
  Admin ist. Hier lassen sich einzelne Konten sperren.
</p>

<ul class="members">
  {#each data.users as u (u.id)}
    <li>
      <div class="who">
        <strong>{u.name}</strong>
        <span class="badge {u.status}">{statusLabel[u.status] ?? u.status}</span>
        {#if u.role === "owner"}<span class="badge owner">Owner</span>{/if}
        {#if u.role === "admin"}<span class="badge admin">Admin</span>{/if}
        {#if !u.linked}<span class="badge unlinked">noch nie mit HA angemeldet</span>{/if}
      </div>
      <div class="actions">
        {#if u.id !== data.me && u.role !== "owner"}
          {#if u.status === "blocked"}
            <form method="POST" action="?/unblock" use:enhance>
              <input type="hidden" name="id" value={u.id} /><button>Entsperren</button>
            </form>
          {:else}
            <form method="POST" action="?/block" use:enhance>
              <input type="hidden" name="id" value={u.id} /><button>Sperren</button>
            </form>
          {/if}
          <form method="POST" action="?/remove" use:enhance onsubmit={confirmDelete(u.name)}>
            <input type="hidden" name="id" value={u.id} /><button class="danger">Löschen</button>
          </form>
        {/if}
      </div>
    </li>
  {/each}
</ul>

<style>
  .back a {
    color: var(--ink);
    font-weight: 600;
    text-transform: uppercase;
    letter-spacing: 0.04em;
  }
  .page-title {
    text-transform: uppercase;
    letter-spacing: 0.04em;
    font-weight: 700;
    font-size: 1.5rem;
    margin: 0.3rem 0 1.1rem;
  }
  .msg {
    padding: 0.6rem 0.85rem;
    border: 2px solid var(--ink);
    border-radius: var(--radius);
    font-weight: 500;
  }
  .msg.err {
    background: #fde8e8;
    color: #9b1c1c;
  }
  .msg.ok {
    background: #e6f4ea;
    color: #1e6b34;
  }
  .lead {
    color: var(--muted);
    margin: 0.4rem 0 1.4rem;
    max-width: 46rem;
  }
  .members {
    list-style: none;
    padding: 0;
    display: flex;
    flex-direction: column;
    gap: 0.7rem;
  }
  .members li {
    background: #fff;
    border: 2.5px solid var(--ink);
    border-radius: var(--radius);
    padding: 0.8rem 1rem;
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 0.6rem;
    box-shadow: 4px 4px 0 var(--ink);
  }
  .who {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    flex-wrap: wrap;
  }
  .who strong {
    text-transform: uppercase;
    letter-spacing: 0.02em;
  }
  .badge {
    font-size: 0.7rem;
    font-weight: 600;
    text-transform: uppercase;
    letter-spacing: 0.03em;
    padding: 0.12rem 0.5rem;
    border: 1.5px solid var(--ink);
    border-radius: 999px;
    background: #eee;
    color: var(--ink);
  }
  .badge.approved {
    background: #bfe6c9;
  }
  .badge.invited {
    background: var(--yellow);
  }
  .badge.blocked {
    background: #f4b4ae;
  }
  .badge.owner {
    background: var(--blue);
    color: #fff;
  }
  .badge.admin {
    background: var(--red);
    color: #fff;
  }
  .badge.unlinked {
    background: #d8d8ea;
  }
  .actions {
    display: flex;
    gap: 0.4rem;
    flex-wrap: wrap;
  }
  .actions form {
    margin: 0;
  }
  .actions button {
    padding: 0.4rem 0.7rem;
    border: 2px solid var(--ink);
    border-radius: var(--radius);
    background: #fff;
    cursor: pointer;
    font: inherit;
    font-weight: 600;
    font-size: 0.82rem;
  }
  .actions button:hover {
    background: var(--accent);
    color: #fff;
  }
  .actions button.danger:hover {
    background: var(--red);
    border-color: var(--red);
  }
</style>
