// The database's copy of the machine is generated from the map, never typed twice. If this fails,
// the state-machine migration was hand-edited or the map changed without regenerating it.
import { readdir, readFile } from 'node:fs/promises';
import { describe, expect, it } from 'vitest';
import { transitionTriples } from '../../../../src/modules/trades/domain/stateMachine.js';
import { transitionFunctionSql } from '../../../../src/modules/trades/domain/stateMachineSql.js';

describe('transitionFunctionSql', () => {
  it('emits one row per edge in the map', () => {
    const sql = transitionFunctionSql();
    for (const [action, from, to] of transitionTriples()) {
      expect(sql).toContain(`('${action}', '${from}', '${to}')`);
    }
    expect(sql.split('\n').filter((line) => line.trim().startsWith("('"))).toHaveLength(
      transitionTriples().length,
    );
  });

  // The function is redefined by every migration that changes the edge list (0023 first, then F-032's
  // dispute withdrawal), and Postgres runs whichever came last. So it is the newest definition that
  // must match the map: an older one matching proves nothing about what the database enforces.
  // Found by content and ordered by the four-digit prefix, never pinned to a number, because
  // migrations are renumbered when branches are merged.
  it('matches the newest migration that defines it, so the map and the database cannot drift', async () => {
    const directory = new URL('../../../../drizzle/', import.meta.url);
    const files = (await readdir(directory)).filter((file) => /^\d{4}_.+\.sql$/.test(file)).sort();
    const defining: string[] = [];
    for (const file of files) {
      const text = await readFile(new URL(file, directory), 'utf8');
      if (text.includes('CREATE OR REPLACE FUNCTION trade.is_valid_transition(')) defining.push(text);
    }
    expect(defining.length).toBeGreaterThanOrEqual(1);
    expect(defining.at(-1)).toContain(transitionFunctionSql());
  });
});
