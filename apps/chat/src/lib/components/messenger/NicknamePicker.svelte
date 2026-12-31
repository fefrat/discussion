<!-- Above the message box: what writing without a name means, and the nicknames to choose from. -->
<script lang="ts">
	import { nameInWords } from '$lib/groups/anonymous';
	import { t, tp } from '$lib/i18n';

	let { groupId, inBranch, onchoose, onclose }: { groupId: string; inBranch: boolean; onchoose: (nickname: string) => void; onclose: () => void } = $props();

	let nicknames = $state<string[]>([]);
	let left = $state<number | null>(null);
	let failed = $state(false);

	async function load() {
		failed = false;
		try {
			const res = await fetch(`/api/nicknames?${new URLSearchParams({ group: groupId })}`);
			if (!res.ok) throw new Error(`HTTP ${res.status}`);
			({ nicknames, left } = (await res.json()) as { nicknames: string[]; left: number });
		} catch (e) {
			console.error('[chat] nicknames not loaded:', e instanceof Error ? e.message : e);
			failed = true;
		}
	}

	$effect(() => {
		void load();
	});

	/** Joining a discussion costs nothing; opening one does. */
	const spent = $derived(!inBranch && left === 0);
</script>

<section class="nicknames" id="nicknames" aria-label={$t('Write without your name')}>
	<h3>{$t('Write without your name')}</h3>
	<p>{$t('Your name is hidden from everyone in the group, admins too. People may still guess who wrote, especially in a small group.')}</p>
	<p>{$t('This is a trial. Whoever runs the database can find out who wrote.')}</p>
	{#if inBranch}<p>{$t('The nickname stays yours in this whole discussion.')}</p>{/if}
	{#if failed}
		<p class="nicknames__error" role="alert">{$t('The nicknames did not load. Try again.')}</p>
	{:else if spent}
		<p class="nicknames__error" role="alert">{$t('You opened enough anonymous discussions for today')}</p>
	{:else if nicknames.length > 0}
		<p class="nicknames__ask">{$t('Choose a nickname:')}</p>
		<div class="nicknames__list">
			{#each nicknames as nickname (nickname)}
				<button type="button" onclick={() => onchoose(nickname)}>{nameInWords(nickname, $t)}</button>
			{/each}
		</div>
		{#if !inBranch && left !== null}<p>{$tp('New anonymous discussions left today: {{count}}', { count: left })}</p>{/if}
	{/if}
	<div class="nicknames__actions">
		{#if !spent}<button type="button" onclick={load}>{$t('Other nicknames')}</button>{/if}
		<button type="button" onclick={onclose}>{$t('Cancel')}</button>
	</div>
</section>

<style lang="scss">
	.nicknames {
		margin: 6px var(--space-sm) 0;
		padding: var(--space-md);
		border-radius: 16px;
		background: var(--chat-bar);
		box-shadow: var(--bubble-shadow);
		color: var(--text-body);

		h3 {
			margin: 0 0 var(--space-xs);
			font-size: 1rem;
		}
		p {
			margin: 0 0 var(--space-xs);
			font-size: 0.85rem;
			color: var(--text-muted);
		}
		.nicknames__error {
			color: var(--critique);
		}
		.nicknames__ask {
			margin-top: var(--space-sm);
			color: var(--text-body);
			font-weight: 600;
		}
	}
	.nicknames__list {
		display: flex;
		flex-wrap: wrap;
		gap: var(--space-sm);
		margin-bottom: var(--space-sm);

		button {
			min-height: 40px;
			padding: 6px 14px;
			border: 1px solid var(--chat-unread);
			border-radius: var(--radius-pill);
			background: none;
			color: var(--text-body);
			font: inherit;
			cursor: pointer;

			&:hover {
				background: var(--chat-row-hover);
			}
		}
	}
	.nicknames__actions {
		display: flex;
		justify-content: flex-end;
		gap: var(--space-md);

		button {
			min-height: 40px;
			border: none;
			background: none;
			color: var(--chat-unread);
			font: inherit;
			cursor: pointer;
		}
	}
	button:focus-visible {
		outline: 2px solid var(--chat-unread);
	}
</style>
