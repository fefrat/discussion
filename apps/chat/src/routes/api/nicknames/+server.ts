/** Nicknames I may choose from in a group: GET ?group= → { nicknames, left } */
import { isHttpError, json, type RequestHandler } from '@sveltejs/kit';
import { anonymousGroup, nicknameChoice } from '$lib/server/anonymous';
import { groupOfMine } from '$lib/server/groupWrites';

export const GET: RequestHandler = async ({ locals, url }) => {
	if (!locals.user) return json({ error: 'Not authenticated' }, { status: 401 });
	const groupId = url.searchParams.get('group') ?? '';
	try {
		await groupOfMine(locals.user, groupId);
		await anonymousGroup(groupId);

		return json(await nicknameChoice(locals.user.uid, groupId), { headers: { 'Cache-Control': 'no-store' } });
	} catch (e) {
		if (isHttpError(e)) return json({ error: e.body.message }, { status: e.status });
		console.error('[chat] nicknames not loaded:', e instanceof Error ? e.message : e);

		return json({ error: 'Failed' }, { status: 500 });
	}
};
