/** Form action of `/g/[id]/info` with which an admin allows anonymous writing. */
import { fail, type RequestEvent } from '@sveltejs/kit';
import { setAnonymous } from './groupAdmin';
import { messageOf, statusOf } from './groupForms';
import { requireUser } from './requireUser';

export const anonymousActions = {
	anonymous: async ({ locals, params, url, request }: RequestEvent<{ id: string }>) => {
		const user = requireUser(locals.user, url);
		const on = (await request.formData()).get('on') === 'true';
		try {
			await setAnonymous(user, params.id, on);
		} catch (e) {
			return fail(statusOf(e), { error: messageOf(e, 'Failed to save') });
		}

		return { anonymous: on };
	},
};
