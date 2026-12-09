#!/usr/bin/env -S node
import type { Contract as Start } from '../../snapshots/397eec512506fb6fe9c821dc5d82401fcb2667d09b099ecc02689d11cd2f6b9a/contract';
import startContract from '../../snapshots/397eec512506fb6fe9c821dc5d82401fcb2667d09b099ecc02689d11cd2f6b9a/contract.json' with { type: 'json' };
import type { Contract as End } from '../../snapshots/f1640e04ebc63a4bc07775d59e9a2c6620ab4fae60325ca2271ea01989fc2a13/contract';
import endContract from '../../snapshots/f1640e04ebc63a4bc07775d59e9a2c6620ab4fae60325ca2271ea01989fc2a13/contract.json' with { type: 'json' };
import { Migration, MigrationCLI, col, lit } from '@prisma/orm-postgres/migration';

export default class M extends Migration<Start, End> {
  override readonly startContractJson = startContract;
  override readonly endContractJson = endContract;

  override get operations() {
    return [
      this.addColumn({
        schema: 'public',
        table: 'course',
        column: col('deadlineDate', 'text', { codecRef: { codecId: 'pg/text@1' } }),
      }),
      this.addColumn({
        schema: 'public',
        table: 'course',
        column: col('deadlineTimeZone', 'text', { codecRef: { codecId: 'pg/text@1' } }),
      }),
      this.addColumn({
        schema: 'public',
        table: 'course',
        column: col('inactivityDays', 'int4', {
          notNull: true,
          default: lit(7),
          codecRef: { codecId: 'pg/int4@1' },
        }),
      }),
    ];
  }
}

MigrationCLI.run(import.meta.url, M);
