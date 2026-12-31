import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

type Row = Record<string, unknown>;
const { db } = vi.hoisted(() => ({ db: new Map<string, Row>() }));

/** As in `slowMode.test.ts`: a small database with real transactions. */
vi.mock('../firebaseAdmin', () => {
	const DELETE = 'DeleteTransform';
	const versions = new Map<string, number>();
	const snap = (path: string) => ({ exists: db.has(path), id: path.split('/')[1], ref: refOf(path), data: () => db.get(path) });
	const refOf = (path: string) => ({ path, id: path.split('/')[1], get: async () => snap(path), set: async (row: Row) => write(path, row), update: async (row: Row) => write(path, { ...db.get(path), ...row }) });
	type Ref = { path: string };
	function write(path: string, row: Row | null) {
		versions.set(path, (versions.get(path) ?? 0) + 1);
		if (!row) return void db.delete(path);
		db.set(path, Object.fromEntries(Object.entries(row).filter(([, v]) => (v as object | undefined)?.constructor?.name !== DELETE)));
	}
	type Filter = [string, string, unknown];
	const query = (name: string, filters: Filter[]) => {
		const get = async () => {
			const docs = [...db.keys()]
				.filter((path) => path.startsWith(`${name}/`))
				.filter((path) =>
					filters.every(([field, op, value]) => {
						const have = field.split('.').reduce<unknown>((at, key) => (at as Row | undefined)?.[key], db.get(path));

						return op === 'in' ? (value as unknown[]).includes(have) : have === value;
					}),
				)
				.map(snap);

			return { docs, empty: docs.length === 0 };
		};

		return { get, limit: () => query(name, filters), where: (...filter: Filter) => query(name, [...filters, filter]) };
	};
	let made = 0;
	const writerInto = (writes: (() => void)[]) => ({
		create: ({ path }: Ref, row: Row) => {
			if (db.has(path)) throw new Error('ALREADY_EXISTS');
			writes.push(() => write(path, row));
		},
		set: ({ path }: Ref, row: Row) => writes.push(() => write(path, row)),
		update: ({ path }: Ref, field: Row | { toString(): string }, value?: unknown) =>
			writes.push(() => write(path, { ...db.get(path), ...(value === undefined ? (field as Row) : { [String(field)]: value }) })),
		delete: ({ path }: Ref) => writes.push(() => write(path, null)),
	});

	return {
		adminDb: {
			collection: (name: string) => ({ ...query(name, []), doc: (id = `new${++made}`) => refOf(`${name}/${id}`) }),
			getAll: async (...refs: Ref[]) => refs.map(({ path }) => snap(path)),
			batch: () => {
				const writes: (() => void)[] = [];

				return { ...writerInto(writes), commit: async () => writes.forEach((run) => run()) };
			},
			runTransaction: async (run: (tx: unknown) => Promise<unknown>) => {
				for (;;) {
					const writes: (() => void)[] = [];
					const seen = new Map<string, number | undefined>();
					const get = async (from: Ref | { get: () => Promise<unknown> }) => {
						if ('path' in from) seen.set(from.path, versions.get(from.path));

						return (from as { get: () => Promise<unknown> }).get();
					};
					const result = await run({ ...writerInto(writes), get });
					await new Promise((done) => setTimeout(done));
					if ([...seen].some(([path, version]) => versions.get(path) !== version)) continue;
					writes.forEach((write) => write());

					return result;
				}
			},
		},
	};
});
vi.mock('$env/dynamic/private', () => ({ env: {} }));

import type { Statement } from '@freedi/shared-types';
import { NEW_A_DAY } from '$lib/groups/anonymous';
import { eventsOf } from '$lib/groups/events';
import { myAnonymity, nicknameChoice, writerOf } from '../anonymous';
import { setAnonymous } from '../groupAdmin';
import { suggestSolution, turnIntoQuestion } from '../groupQuestions';
import { sendGroupMessage } from '../groupWrites';
import { deleteMessage, editMessage } from '../messageEdit';
import { hideMessage } from '../messageHide';
import { setVote } from '../messageVotes';
import { report } from '../reports';

const DANA = { uid: 'uid-dana', displayName: 'Dana Levi', email: 'dana@example.com', photoURL: 'https://example.com/dana.png' };
const NOA = { uid: 'uid-noa', displayName: 'Noa', email: null, photoURL: null };
const BOSS = { uid: 'uid-boss', displayName: 'Boss', email: null, photoURL: null };
const setRole = (uid: string, id: string, role: string) => db.set(`statementsSubscribe/${uid}--${id}`, { userId: uid, statementId: id, role });
const message = (id: string) => db.get(`statements/${id}`) as unknown as Statement & { chatNickname?: string };
const send = (user: typeof NOA | typeof DANA, id: string, nickname?: string, branchOf?: string, text = id) =>
	sendGroupMessage(user, 'g', text, { id, nickname, branchOf });
/** Every document except those that only the server reads. */
const seenByOthers = () => JSON.stringify([...db].filter(([path]) => !/^(chatAliases|chatLastMessages|chatHidden|statementsSubscribe)\//.test(path)));
const START = 1_000_000_000;

beforeEach(async () => {
	vi.useFakeTimers({ now: START, toFake: ['Date'] });
	db.clear();
	const container = (statementId: string, parentId: string) =>
		db.set(`statements/${statementId}`, { statementId, parentId, topParentId: 'c', statement: statementId, creatorId: 'chief', statementType: 'group', accessScope: 'c' });
	container('c', 'top');
	container('g', 'c');
	setRole(BOSS.uid, 'g', 'admin');
	for (const { uid } of [DANA, NOA, BOSS]) setRole(uid, 'c', 'member');
	for (const { uid } of [DANA, NOA]) setRole(uid, 'g', 'member');
	await setAnonymous(BOSS, 'g', true);
});
afterEach(() => vi.useRealTimers());

describe('who wrote', () => {
	it('is in no document that others can read, also with several lines and after an edit', async () => {
		await send(DANA, 'm', 'Curious owl', undefined, 'one\ntwo\nthree');
		await send(DANA, 'r', 'Curious owl', 'm');
		await editMessage(DANA, 'g', 'm', 'four\nfive\nsix');
		const seen = seenByOthers();
		for (const secret of [DANA.uid, 'Dana', 'dana@', 'dana.png']) expect(seen).not.toContain(secret);
		expect(message('m')).toMatchObject({ statement: 'four', chatNickname: 'Curious owl', creator: { displayName: 'Curious owl' } });
	});

	it('is known to the server', async () => {
		await send(DANA, 'm', 'Curious owl');
		expect(await writerOf(message('m'))).toBe(DANA.uid);
	});

	it('is not told by two discussions of one person', async () => {
		await send(DANA, 'm', 'Curious owl');
		await send(DANA, 'n', 'Quiet oak');
		expect(message('m').creatorId).not.toBe(message('n').creatorId);
	});

	it('stays hidden when the message is reported and hidden, and the writer is told', async () => {
		await send(DANA, 'm', 'Curious owl');
		await report(NOA, 'g', { kind: 'message', id: 'm' }, 'spam', '');
		await hideMessage(BOSS, 'g', 'm', 'offensive');
		const log = JSON.stringify([...db].filter(([path]) => path.startsWith('chatModerationLog/')));
		expect(log).toContain('Curious owl');
		expect(log).not.toContain(DANA.uid);
		expect(log).not.toContain('Dana');
		expect([...db.values()].filter((row) => row.userId === DANA.uid && String(row.notificationId).endsWith('_hidden'))).toHaveLength(1);
	});

	it('stays hidden after anonymous writing is turned off', async () => {
		await send(DANA, 'm', 'Curious owl');
		await setAnonymous(BOSS, 'g', false);
		expect(message('m').creator.displayName).toBe('Curious owl');
		await expect(send(DANA, 'n', 'Quiet oak')).rejects.toMatchObject({ status: 403 });
	});

	it('is told to the writer alone', async () => {
		await send(DANA, 'm', 'Curious owl');
		expect((await myAnonymity(DANA.uid, 'g')).aliases).toEqual([message('m').creatorId]);
		expect((await myAnonymity(NOA.uid, 'g')).aliases).toEqual([]);
	});
});

describe('my anonymous message', () => {
	beforeEach(() => send(DANA, 'm', 'Curious owl'));

	it('can be changed and deleted by me alone', async () => {
		await expect(editMessage(NOA, 'g', 'm', 'x')).rejects.toMatchObject({ status: 403 });
		await expect(deleteMessage(BOSS, 'g', 'm')).rejects.toMatchObject({ status: 403 });
		await deleteMessage(DANA, 'g', 'm');
		expect(message('m').deletedAt).toBe(START);
	});

	it('gets no vote from me', async () => {
		await expect(setVote(DANA, 'g', 'm', 1)).rejects.toMatchObject({ status: 400 });
		await setVote(NOA, 'g', 'm', 1);
	});

	it('is not made a question by me, and gets no solution from me by name', async () => {
		await expect(turnIntoQuestion(DANA, 'g', 'm')).rejects.toMatchObject({ status: 403 });
		await turnIntoQuestion(BOSS, 'g', 'm');
		await expect(suggestSolution(DANA, 'g', 'm', 'mine')).rejects.toMatchObject({ status: 409 });
	});
});

describe('one identity in a discussion', () => {
	it('keeps to the nickname, whatever is asked for later', async () => {
		await send(NOA, 'm');
		await send(DANA, 'r1', 'Curious owl', 'm');
		await send(DANA, 'r2', 'Quiet oak', 'm');
		expect(message('r2')).toMatchObject({ chatNickname: 'Curious owl', creatorId: message('r1').creatorId });
		await expect(send(DANA, 'r3', undefined, 'm')).rejects.toMatchObject({ status: 409 });
	});

	it('keeps to the name of whoever wrote by name first', async () => {
		await send(DANA, 'm');
		await expect(send(DANA, 'r1', 'Curious owl', 'm')).rejects.toMatchObject({ status: 409 });
		await send(NOA, 'n');
		await send(DANA, 'r2', undefined, 'n');
		await expect(send(DANA, 'r3', 'Curious owl', 'n')).rejects.toMatchObject({ status: 409 });
	});

	it('is a choice for each message in the group itself', async () => {
		await send(DANA, 'm', 'Curious owl');
		await send(DANA, 'n');
		expect([message('m').creator.displayName, message('n').creator.displayName]).toEqual(['Curious owl', 'Dana Levi']);
	});
});

describe('nicknames', () => {
	it('are never shared by two people, nor made up', async () => {
		await send(DANA, 'm', 'Curious owl');
		await expect(send(NOA, 'n', 'Curious owl')).rejects.toMatchObject({ status: 409 });
		await expect(send(NOA, 'n', 'Dana Levi')).rejects.toMatchObject({ status: 400 });
		expect((await nicknameChoice(NOA.uid, 'g')).nicknames).not.toContain('Curious owl');
	});

	it('open so many discussions a day, and replies are free', async () => {
		for (const [i, name] of ['Curious owl', 'Quiet oak', 'Busy bee'].entries()) await send(DANA, `m${i}`, name);
		expect((await nicknameChoice(DANA.uid, 'g')).left).toBe(0);
		await expect(send(DANA, 'more', 'Green fern')).rejects.toMatchObject({ status: 429 });
		for (let i = 0; i < 10; i++) await send(DANA, `r${i}`, 'Curious owl', 'm0');
		await send(NOA, 'n');
		await send(DANA, 'joined', 'Green fern', 'n');
		vi.setSystemTime(START + 24 * 60 * 60 * 1000 + 1);
		expect((await nicknameChoice(DANA.uid, 'g')).left).toBe(NEW_A_DAY);
		await send(DANA, 'more', 'Red maple');
	});
});

describe('the setting', () => {
	it('is for admins, and leaves one grey line', async () => {
		await expect(setAnonymous(DANA, 'g', false)).rejects.toMatchObject({ status: 403 });
		await setAnonymous(BOSS, 'g', true);
		expect(eventsOf(message('g'))).toHaveLength(1);
	});

	it('is off until an admin turns it on', async () => {
		db.set('statements/g', { ...db.get('statements/g'), chatAnonymous: undefined });
		await expect(send(DANA, 'm', 'Curious owl')).rejects.toMatchObject({ status: 403 });
	});
});
