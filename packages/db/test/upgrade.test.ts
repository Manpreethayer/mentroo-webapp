import { randomUUID } from 'node:crypto';
import postgres from 'postgres';
import { afterAll, expect, it } from 'vitest';
import { testDatabase } from '../src/testing';

const owner = randomUUID();
const guest = randomUUID();
const pg = await testDatabase('upgrade', undefined, async (file, sql) => {
  if (file !== '0017_sharing_roles.sql') return;
  await sql`insert into profiles (id, display_name) values (${owner}, 'Owner'), (${guest}, 'Guest')`;
  await sql`insert into boards (owner_id, title, everyone_can_draw, invite_version)
    values (${owner}, 'A', true, 3), (${owner}, 'B', false, 5)`;
  await sql`insert into board_members (board_id, user_id, role)
    select id, ${guest}, 'participant' from boards where owner_id = ${owner}`;
});

afterAll(async () => {
  await pg?.drop();
});

it.skipIf(!pg)(
  'preserves existing link permissions, versions and members while new boards start private',
  async () => {
    if (!pg) return;
    const sql = postgres(pg.url, { max: 1 });
    try {
      const upgraded = await sql`select title, sharing, invite_version, role, invitation_id
      from boards join board_members on boards.id = board_id where user_id = ${guest} order by title`;
      expect(upgraded).toEqual([
        {
          title: 'A',
          sharing: 'editor',
          invite_version: 3,
          role: 'participant',
          invitation_id: null,
        },
        {
          title: 'B',
          sharing: 'viewer',
          invite_version: 5,
          role: 'participant',
          invitation_id: null,
        },
      ]);
      const [created] =
        await sql`insert into boards (owner_id, title) values (${owner}, 'New') returning sharing`;
      expect(created?.sharing).toBe('private');
    } finally {
      await sql.end();
    }
  },
);
