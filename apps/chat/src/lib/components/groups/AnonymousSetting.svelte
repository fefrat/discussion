<!-- For admins: whether members may write without their name in this group. Posts to the page's `?/anonymous`. -->
<script lang="ts">
	import { enhance } from '$app/forms';
	import { NEW_A_DAY } from '$lib/groups/anonymous';
	import { t, tp } from '$lib/i18n';
	import RowButton from '$lib/components/messenger/RowButton.svelte';

	let { on }: { on: boolean } = $props();

	let dialog: HTMLDialogElement | undefined = $state();
	let busy = $state(false);
	let error = $state('');

	function open() {
		error = '';
		dialog?.showModal();
	}
</script>

<RowButton icon="leaf" label={`${$t('Anonymous writing')}: ${on ? $t('On') : $t('Off')}`} onclick={open} />

<dialog bind:this={dialog} class="dialog" aria-labelledby="anonymous-title">
	<form
		method="POST"
		action="?/anonymous"
		use:enhance={() => {
			busy = true;
			error = '';

			return async ({ result, update }) => {
				busy = false;
				if (result.type !== 'success') {
					error = $t('The change was not saved. Try again.');
					return;
				}
				dialog?.close();
				await update({ reset: false });
			};
		}}
	>
		<h2 id="anonymous-title">{$t('Anonymous writing')}</h2>
		{#if on}
			<p class="dialog__note">{$t('New messages will be by name only. Messages that were written anonymously stay anonymous.')}</p>
		{:else}
			<p class="dialog__note">{$t('Members can write under a nickname. Nobody in the group sees who wrote, admins too. You can still hide a message.')}</p>
			<p class="dialog__note">{$tp('Each person can open {{count}} anonymous discussions a day.', { count: NEW_A_DAY })}</p>
			<p class="dialog__note">{$t('This is a trial. Whoever runs the database can find out who wrote.')}</p>
		{/if}
		<input type="hidden" name="on" value={!on} />
		{#if error}<p class="dialog__error" role="alert">{error}</p>{/if}
		<div class="dialog__buttons">
			<button type="button" onclick={() => dialog?.close()}>{$t('Cancel')}</button>
			<button disabled={busy}>{on ? $t('Turn off anonymous writing') : $t('Allow anonymous writing')}</button>
		</div>
	</form>
</dialog>

<style lang="scss">
	@use '../../../styles/mixins' as *;

	.dialog {
		@include small-dialog;
	}
</style>
