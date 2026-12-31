/**
 * Keeps who is behind an anonymous message (`$lib/groups/anonymous.ts`), in
 * `chatAliases/{discussion}--{uid}`. Only the server reads and writes it: Freedi's rules
 * refuse every collection they do not name. A discussion is a message of the group's
 * conversation with its branch. A person has one alias in each, so nobody can join what they
 * wrote in one discussion to what they wrote in another.
 *
 * Nothing here may put a uid beside a nickname into a log, an error, or an answer to a browser.
 */
import { error } from '@sveltejs/kit';
import type { Transaction } from 'firebase-admin/firestore';
import { Collections, getRandomUID } from '@freedi/shared-types';
import type { Statement } from '@freedi/shared-types';
import { NEW_A_DAY, NOBODY, allowsAnonymous, freeNicknames, isNickname, nicknameOf, type MyAnonymity, type WithAnonymous } from '$lib/groups/anonymous';
import { isGroup } from '$lib/groups/model';
import { adminDb } from './firebaseAdmin';
import { getStatement } from './conversation';
import type { SessionUser } from './writeActions';

const DAY_MS = 24 * 60 * 60 * 1000;

interface AliasRecord {
	/** Stands in the message where a uid would. Random: it says nothing about the person. */
	alias: string;
	nickname: string;
	uid: string;
	groupId: string;
	discussionId: string;
	/** This person opened the discussion, and did not join one. */
	opened: boolean;
	at: number;
}

const aliases = () => adminDb.collection('chatAliases');
const aliasRef = (discussionId: string, uid: string) => aliases().doc(`${discussionId}--${uid}`);
const statements = () => adminDb.collection(Collections.statements);
const recordsIn = (snap: { docs: { data: () => unknown }[] }) => snap.docs.map((doc) => doc.data() as AliasRecord);

/** The person who wrote a message, for the server's own use. Never send it to a browser. */
export async function writerOf(message: Statement): Promise<string> {
	if (!nicknameOf(message)) return message.creatorId;
	const [record] = recordsIn(await aliases().where('alias', '==', message.creatorId).get());

	return record?.uid ?? message.creatorId;
}

/** The people behind these writers, some of whom may be aliases in this branch. */
export async function peopleIn(discussionId: string, writers: Iterable<string>): Promise<Set<string>> {
	const behind = new Map(recordsIn(await aliases().where('discussionId', '==', discussionId).get()).map((r) => [r.alias, r.uid]));

	return new Set([...writers].map((writer) => behind.get(writer) ?? writer));
}

const byName = (branchId: string, uid: string) => statements().where('parentId', '==', branchId).where('creatorId', '==', uid).limit(1);

/** What this person's own browser may know about them. `branch`: the message whose branch is open. */
export async function myAnonymity(uid: string, groupId: string, branch?: Statement): Promise<MyAnonymity> {
	const [mine, named] = await Promise.all([
		aliases().where('uid', '==', uid).where('groupId', '==', groupId).get(),
		branch ? byName(branch.statementId, uid).get() : null,
	]);
	const records = recordsIn(mine);
	if (!branch) return { ...NOBODY, aliases: records.map((r) => r.alias) };

	return {
		aliases: records.map((r) => r.alias),
		nickname: records.find((r) => r.discussionId === branch.statementId)?.nickname ?? null,
		named: branch.creatorId === uid || !named?.empty,
	};
}

/** Nicknames to choose from in this group, and how many discussions this person may still open today. */
export async function nicknameChoice(uid: string, groupId: string): Promise<{ nicknames: string[]; left: number }> {
	const taken = recordsIn(await aliases().where('groupId', '==', groupId).get());

	return { nicknames: freeNicknames(new Set(taken.map((r) => r.nickname))), left: leftOf(taken, uid) };
}

function leftOf(records: AliasRecord[], uid: string): number {
	const since = Date.now() - DAY_MS;

	return Math.max(0, NEW_A_DAY - records.filter((r) => r.uid === uid && r.opened && r.at > since).length);
}

/**
 * Says as whom a message is written, inside the transaction that stores it: as an alias, or
 * null for by name. All reads come before `save`. In a branch a person has one identity, so
 * that nobody backs themselves up as somebody else: whoever wrote there by name stays with
 * it, and whoever wrote anonymously too. The group's conversation is a row of many
 * discussions, and there each message is a choice of its own.
 */
export async function identityIn(
	tx: Transaction,
	uid: string,
	{ group, branch, messageId, nickname }: { group: Statement; branch: Statement | null; messageId: string; nickname?: string },
): Promise<{ alias: string; nickname: string; save: () => void } | null> {
	const allowed = allowsAnonymous(group);
	const ref = aliasRef(branch?.statementId ?? messageId, uid);
	const had = branch ? ((await tx.get(ref)).data() as AliasRecord | undefined) : undefined;
	if (!nickname) {
		// Turned off meanwhile: then their name is all they can still write under.
		if (had && allowed) throw error(409, 'You write anonymously in this discussion');

		return null;
	}
	if (!allowed) throw error(403, 'Anonymous writing is off in this group');
	if (had) return { alias: had.alias, nickname: had.nickname, save: () => {} };

	if (!isNickname(nickname)) throw error(400, 'Choose a nickname from the list');
	if (branch && (branch.creatorId === uid || !(await tx.get(byName(branch.statementId, uid))).empty)) {
		throw error(409, 'You already write by name in this discussion');
	}
	// The whole group is read, so that two people cannot take one nickname at the same moment.
	const records = recordsIn(await tx.get(aliases().where('groupId', '==', group.statementId)));
	if (records.some((r) => r.nickname === nickname)) throw error(409, 'Somebody already has this nickname. Choose another one.');
	if (!branch && leftOf(records, uid) === 0) throw error(429, 'You opened enough anonymous discussions for today');

	const record: AliasRecord = {
		alias: `anonymous-${getRandomUID()}`,
		nickname,
		uid,
		groupId: group.statementId,
		discussionId: branch?.statementId ?? messageId,
		opened: !branch,
		at: Date.now(),
	};

	return { alias: record.alias, nickname, save: () => void tx.create(ref, record) };
}

/** The message with the alias in place of its writer. */
export function underAlias(message: Statement, { alias, nickname }: { alias: string; nickname: string }): Statement {
	const hidden: WithAnonymous = {
		...message,
		creatorId: alias,
		creator: { uid: alias, displayName: nickname, photoURL: null, isAnonymous: true },
		chatNickname: nickname,
	};

	return hidden;
}

/** Whether this person writes anonymously in the discussion of this message. For what cannot be done under a nickname yet. */
export async function refuseAnonymousIn(user: SessionUser, messageId: string): Promise<void> {
	if ((await aliasRef(messageId, user.uid).get()).exists) throw error(409, 'You write anonymously in this discussion');
}

/** The group, when anonymous writing is on in it. */
export async function anonymousGroup(groupId: string): Promise<Statement> {
	const group = await getStatement(groupId);
	if (!group || !isGroup(group) || group.hide) throw error(404, 'Group not found');
	if (!allowsAnonymous(group)) throw error(403, 'Anonymous writing is off in this group');

	return group;
}
