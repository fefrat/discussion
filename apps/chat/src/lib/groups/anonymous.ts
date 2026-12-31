/**
 * Anonymous writing: in a group where an admin allowed it, a member may write under a
 * nickname. Everybody who may read a group gets its messages straight from the database, so
 * the message itself holds the nickname and an alias in place of the writer. Who is behind
 * an alias is known to the server alone (`server/anonymous.ts`).
 *
 * A trial. The team has not decided these yet; each can be changed in one place:
 *   - how many new discussions a person may open in a day: `NEW_A_DAY`
 *   - one identity in each discussion: `identityIn` in `server/anonymous.ts`
 */
import type { Statement } from '@freedi/shared-types';
import { isAnnouncements } from './model';

/** New anonymous discussions that one person may open in a group in 24 hours. Replies inside one are not counted. */
export const NEW_A_DAY = 3;
/** How many nicknames there are to choose from at a time. */
export const SUGGESTIONS = 5;

/** This app's own fields, not in Freedi's types. */
export type WithAnonymous = Statement & {
	/** On a group: members may write anonymously. */
	chatAnonymous?: boolean;
	/** On a message: the nickname it was written under. */
	chatNickname?: string;
};

/** Only admins write in Announcements: a nickname there would hide nothing. */
export function allowsAnonymous(group: Statement): boolean {
	return !isAnnouncements(group) && (group as WithAnonymous).chatAnonymous === true;
}

export function nicknameOf(message: Statement): string | null {
	return (message as WithAnonymous).chatNickname ?? null;
}

/**
 * Whole names and not an animal and an adjective apart: in Hebrew and other languages the two
 * must agree. Each is a translation key. None may sound like an insult in any of the languages.
 */
export const NICKNAMES = [
	'Curious owl',
	'Quiet oak',
	'Cheerful dolphin',
	'Patient turtle',
	'Bright sunflower',
	'Gentle deer',
	'Wandering stork',
	'Tall cypress',
	'Swift swallow',
	'Calm willow',
	'Friendly otter',
	'Wild poppy',
	'Thoughtful heron',
	'Old olive tree',
	'Busy bee',
	'Morning jasmine',
	'Playful squirrel',
	'Green fern',
	'Brave eagle',
	'White lily',
	'Sleepy koala',
	'Mountain cedar',
	'Blue butterfly',
	'Sweet fig tree',
	'Singing nightingale',
	'Sea turtle',
	'Red maple',
	'Little hedgehog',
	'Desert acacia',
	'Night firefly',
] as const;

const KNOWN: ReadonlySet<string> = new Set(NICKNAMES);
const NUMBERED = /^(.+?)(?: (\d+))?$/;

export function isNickname(value: unknown): value is string {
	return typeof value === 'string' && value.length <= 40 && KNOWN.has(NUMBERED.exec(value)?.[1] ?? '');
}

/** A writer's name as it is shown: a nickname in the reader's language, any other name as it is. */
export function nameInWords(name: string | null | undefined, t: (key: string) => string): string {
	if (!isNickname(name)) return name ?? '';
	const [, base, number] = NUMBERED.exec(name) as RegExpExecArray;

	return number ? `${t(base)} ${number}` : t(base);
}

/** Nicknames that nobody has in this group yet, in random order. With all of them taken: the same with a number. */
export function freeNicknames(taken: ReadonlySet<string>, count = SUGGESTIONS, random: () => number = Math.random): string[] {
	const free: string[] = [];
	for (let round = 1; free.length < count; round++) {
		const names = NICKNAMES.map((name) => (round === 1 ? name : `${name} ${round}`)).filter((name) => !taken.has(name));
		while (names.length > 0 && free.length < count) free.push(...names.splice(Math.floor(random() * names.length), 1));
	}

	return free;
}

/** What the browser is told about me in this group, or in one branch of it. Never about anybody else. */
export interface MyAnonymity {
	/** My aliases here: messages by them are mine. */
	aliases: string[];
	/** My nickname in this branch, when I already write in it anonymously. */
	nickname: string | null;
	/** I already wrote in this branch by name, so I stay with my name. */
	named: boolean;
}

export const NOBODY: MyAnonymity = { aliases: [], nickname: null, named: false };

/**
 * My anonymous messages with me as the writer, so that every screen treats them as mine. Only
 * in my own browser. `sent`: messages of a moment ago, whose alias I was not told yet.
 */
export function asMine<T extends Statement>(messages: T[], uid: string, aliases: readonly string[], sent: readonly string[] = []): T[] {
	if (aliases.length === 0 && sent.length === 0) return messages;

	return messages.map((message) =>
		nicknameOf(message) && (aliases.includes(message.creatorId) || sent.includes(message.statementId)) ? { ...message, creatorId: uid } : message,
	);
}
