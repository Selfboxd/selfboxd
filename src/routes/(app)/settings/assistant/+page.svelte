<script lang="ts">
	import { enhance } from '$app/forms';
	import { resolve } from '$app/paths';
	import ChoiceGroup from '#lib/components/ChoiceGroup.svelte';
	import FormError from '#lib/components/FormError.svelte';
	import FormNotice from '#lib/components/FormNotice.svelte';
	import Icon from '#lib/components/Icon.svelte';
	import { formatDate } from '#lib/i18n/dates.js';
	import { errorMessage } from '#lib/i18n/errors.js';
	import { m } from '#lib/paraglide/messages.js';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();

	let access = $state<'write' | 'read'>('write');
	let copied = $state<'address' | 'key' | 'public' | null>(null);

	const id = $props.id();

	/** The key just created, with its secret, shown this once. */
	const created = $derived(
		form?.action === 'create' && 'token' in form && form.token
			? { name: form.name, token: form.token }
			: null
	);

	async function copy(what: 'address' | 'key' | 'public', text: string) {
		await navigator.clipboard.writeText(text);
		copied = what;
	}
</script>

<svelte:head>
	<title>{m.settings_tab_assistant()} - Selfboxd</title>
</svelte:head>

<div class="assistant">
	<header class="intro">
		<p class="lead">{m.assistant_intro()}</p>
		<p class="hint">{m.assistant_how()}</p>
	</header>

	<section class="row">
		<div class="label">
			<h3>{m.assistant_address()}</h3>
			<p class="hint">{m.assistant_address_hint()}</p>
		</div>
		<div class="controls">
			<div class="secret">
				<input
					class="field-input mono"
					readonly
					value={data.address}
					aria-label={m.assistant_address()}
				/>
				<button
					class="tool"
					type="button"
					aria-label={copied === 'address' ? m.public_copied() : m.public_copy()}
					title={copied === 'address' ? m.public_copied() : m.public_copy()}
					onclick={() => copy('address', data.address)}
				>
					<Icon name={copied === 'address' ? 'check' : 'copy'} />
				</button>
			</div>
		</div>
	</section>

	<form method="POST" action="?/create" class="row" use:enhance>
		<div class="label">
			<h3>{m.assistant_new()}</h3>
			<p class="hint">{m.assistant_new_hint()}</p>
		</div>
		<div class="controls">
			{#if form?.action === 'create' && 'error' in form}
				<FormError message={errorMessage(form.error)} />
			{/if}
			<label class="field-label" for="{id}-name">{m.assistant_name()}</label>
			<input
				class="field-input"
				id="{id}-name"
				name="name"
				required
				maxlength={data.nameMaxLength}
				placeholder={m.assistant_name_placeholder()}
				autocomplete="off"
			/>
			<ChoiceGroup
				name="access"
				label={m.assistant_access()}
				bind:value={access}
				options={[
					{ value: 'write', label: m.assistant_access_write() },
					{ value: 'read', label: m.assistant_access_read() }
				]}
			/>
			<p class="hint">
				{access === 'write' ? m.assistant_access_write_hint() : m.assistant_access_read_hint()}
			</p>
			<button class="button button-primary">{m.assistant_create()}</button>
		</div>
	</form>

	{#if created}
		<section class="row created" aria-live="polite">
			<div class="label">
				<h3>{m.assistant_key_title({ name: created.name })}</h3>
				<p class="hint">{m.assistant_key_once()}</p>
			</div>
			<div class="controls">
				<div class="secret">
					<input
						class="field-input mono"
						readonly
						value={created.token}
						aria-label={m.assistant_key()}
					/>
					<button
						class="tool"
						type="button"
						aria-label={copied === 'key' ? m.public_copied() : m.public_copy()}
						title={copied === 'key' ? m.public_copied() : m.public_copy()}
						onclick={() => copy('key', created.token)}
					>
						<Icon name={copied === 'key' ? 'check' : 'copy'} />
					</button>
				</div>
				<ol class="steps">
					<li>{m.assistant_step_connector()}</li>
					<li>{m.assistant_step_address()}</li>
					<li>{m.assistant_step_key()}</li>
				</ol>
			</div>
		</section>
	{/if}

	<section class="row">
		<div class="label">
			<h3>{m.assistant_keys()}</h3>
			<p class="hint">{m.assistant_keys_hint()}</p>
		</div>
		<div class="controls">
			{#if form?.action === 'revoke' && !('error' in form)}
				<FormNotice message={m.assistant_revoked()} />
			{/if}
			{#if data.keys.length === 0}
				<p class="hint">{m.assistant_keys_none()}</p>
			{:else}
				<ul class="keys">
					{#each data.keys as key (key.id)}
						<li>
							<div class="key">
								<span class="key-name">
									{key.name}
									<span class="badge" class:read={!key.canWrite}>
										{key.canWrite ? m.assistant_access_write() : m.assistant_access_read()}
									</span>
								</span>
								<span class="key-date">
									{key.lastUsedAt
										? m.session_last_used({ date: formatDate(key.lastUsedAt) })
										: m.assistant_never_used()}
								</span>
							</div>
							<form method="POST" action="?/revoke" use:enhance>
								<input type="hidden" name="keyId" value={key.id} />
								<button
									class="button button-secondary"
									aria-label={m.assistant_revoke_named({ name: key.name })}
								>
									{m.assistant_revoke()}
								</button>
							</form>
						</li>
					{/each}
				</ul>
			{/if}
		</div>
	</section>

	<section class="row">
		<div class="label">
			<h3>{m.assistant_public()}</h3>
			<p class="hint">{m.assistant_public_hint()}</p>
		</div>
		<div class="controls">
			{#if typeof data.publicServer === 'object'}
				{@const address = data.publicServer.address}
				<div class="secret">
					<input
						class="field-input mono"
						readonly
						value={address}
						aria-label={m.assistant_public()}
					/>
					<button
						class="tool"
						type="button"
						aria-label={copied === 'public' ? m.public_copied() : m.public_copy()}
						title={copied === 'public' ? m.public_copied() : m.public_copy()}
						onclick={() => copy('public', address)}
					>
						<Icon name={copied === 'public' ? 'check' : 'copy'} />
					</button>
				</div>
				<p class="hint">{m.assistant_public_steps()}</p>
			{:else}
				<p class="hint">
					{data.publicServer === 'locked' ? m.assistant_public_locked() : m.assistant_public_off()}
				</p>
				<a class="button button-secondary" href={resolve('/(app)/settings/public')}>
					{m.assistant_public_open()}
				</a>
			{/if}
		</div>
	</section>
</div>

<style>
	.assistant {
		display: flex;
		flex-direction: column;
		max-width: var(--settings-wide);
	}

	.intro {
		padding-bottom: var(--space-6);
	}

	.lead {
		margin-bottom: var(--space-2);
		color: var(--color-text-strong);
	}

	.hint {
		color: var(--color-text-muted);
		font-size: var(--font-size-small);
	}

	.row {
		display: grid;
		grid-template-columns: minmax(0, 16rem) minmax(0, 1fr);
		gap: var(--space-3) var(--space-8);
		padding: var(--space-6) 0;
		border-top: 1px solid var(--color-border-subtle);
	}

	.label {
		display: flex;
		flex-direction: column;
		gap: var(--space-1);
	}

	h3 {
		color: var(--color-heading);
		font-family: var(--font-body);
		font-size: var(--font-size-body);
		font-weight: 700;
	}

	.controls {
		display: flex;
		flex-direction: column;
		gap: var(--space-3);
		align-items: flex-start;
	}

	.controls > input,
	.controls > .secret,
	.controls > .keys {
		width: 100%;
	}

	.mono {
		font-family: var(--font-mono);
		font-size: var(--font-size-small);
	}

	.secret {
		display: flex;
		gap: var(--space-1);
		align-items: center;
	}

	.secret input {
		min-width: 0;
		flex: 1;
	}

	.tool {
		display: flex;
		padding: var(--space-2);
		border: 0;
		border-radius: var(--radius-small);
		background: var(--color-panel);
		color: var(--color-text-strong);
		cursor: pointer;
	}

	.tool:hover {
		background: var(--color-well-hover);
		color: var(--color-heading);
	}

	.steps {
		margin: 0;
		padding-inline-start: var(--space-4);
		color: var(--color-text-strong);
		font-size: var(--font-size-small);
	}

	.keys {
		margin: 0;
		padding: 0;
		list-style: none;
	}

	.keys li {
		display: flex;
		gap: var(--space-4);
		align-items: center;
		justify-content: space-between;
		padding: var(--space-3) 0;
		border-bottom: 1px solid var(--color-border);
	}

	.keys li:first-child {
		padding-top: 0;
	}

	.key {
		display: flex;
		min-width: 0;
		flex: 1;
		flex-direction: column;
		gap: var(--space-1);
	}

	.key-name {
		display: flex;
		flex-wrap: wrap;
		gap: var(--space-2);
		align-items: center;
		color: var(--color-heading);
		font-weight: 700;
	}

	.key-date {
		color: var(--color-text-muted);
		font-size: var(--font-size-small);
	}

	.badge {
		padding: 0 var(--space-2);
		white-space: nowrap;
		border-radius: var(--radius-small);
		background: var(--color-accent);
		color: var(--color-accent-contrast);
		font-size: var(--font-size-small);
		font-weight: 700;
	}

	.badge.read {
		background: var(--color-panel);
		color: var(--color-text-strong);
	}

	@media (max-width: 48rem) {
		.row {
			grid-template-columns: minmax(0, 1fr);
		}
	}
</style>
