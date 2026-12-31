import { describe, expect, it } from 'vitest';
import type { Statement } from '@freedi/shared-types';
import { localDictionaries } from '$lib/i18n-local';
import { NICKNAMES, SUGGESTIONS, asMine, freeNicknames, isNickname, nameInWords } from '../anonymous';
import { layoutConversation } from '../conversation';

const he = (key: string) => localDictionaries.he[key] ?? key;

describe('nicknames', () => {
	it('have words of their own in every language', () => {
		for (const words of Object.values(localDictionaries)) {
			const names = NICKNAMES.map((name) => words[name]);
			expect(names.every(Boolean)).toBe(true);
			expect(new Set(names).size).toBe(NICKNAMES.length);
		}
	});

	it('are offered only while free, and get a number when all are taken', () => {
		const taken = new Set<string>(NICKNAMES.slice(2));
		const free = freeNicknames(taken);
		expect(free).toHaveLength(SUGGESTIONS);
		expect(new Set(free).size).toBe(SUGGESTIONS);
		expect(free).toEqual(expect.arrayContaining(['Curious owl', 'Quiet oak']));
		expect(free.every(isNickname)).toBe(true);
		expect(free.some((name) => name.endsWith(' 2'))).toBe(true);
	});

	it('are shown in the language of the reader, and other names as they are', () => {
		expect(nameInWords('Curious owl', he)).toBe('ינשוף סקרן');
		expect(nameInWords('Curious owl 2', he)).toBe('ינשוף סקרן 2');
		expect(nameInWords('Message', he)).toBe('Message');
		expect(nameInWords(undefined, he)).toBe('');
	});
});

describe('asMine', () => {
	const message = (statementId: string, creatorId: string, chatNickname?: string) => ({ statementId, creatorId, chatNickname, createdAt: 1 }) as unknown as Statement;

	it('takes only messages of my aliases, or sent a moment ago', () => {
		const all = [message('a', 'x', 'Curious owl'), message('b', 'y', 'Quiet oak'), message('c', 'z', 'Busy bee'), message('d', 'noa')];
		expect(asMine(all, 'me', ['x'], ['c', 'd']).map((m) => m.creatorId)).toEqual(['me', 'y', 'me', 'noa']);
	});

	it('does not run together with what I wrote by name', () => {
		const rows = layoutConversation([message('a', 'me'), message('b', 'me', 'Curious owl'), message('c', 'me', 'Curious owl')], 'me');
		expect(rows.map((row) => row.firstInRun)).toEqual([true, true, false]);
	});
});
