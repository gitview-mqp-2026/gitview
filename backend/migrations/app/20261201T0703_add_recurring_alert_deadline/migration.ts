#!/usr/bin/env -S node
import type { Contract as End } from '../../snapshots/81fdde180c5d7be5713b8106ba0f1a7276eb132fbd0622ca0b1fc8e2c2bebc78/contract';
import endContract from '../../snapshots/81fdde180c5d7be5713b8106ba0f1a7276eb132fbd0622ca0b1fc8e2c2bebc78/contract.json' with { type: 'json' };
import type { Contract as Start } from '../../snapshots/f1640e04ebc63a4bc07775d59e9a2c6620ab4fae60325ca2271ea01989fc2a13/contract';
import startContract from '../../snapshots/f1640e04ebc63a4bc07775d59e9a2c6620ab4fae60325ca2271ea01989fc2a13/contract.json' with { type: 'json' };
import { Migration, MigrationCLI, col } from '@prisma/orm-postgres/migration';

export default class M extends Migration<Start, End> {
  override readonly startContractJson = startContract;
  override readonly endContractJson = endContract;

  override get operations() {
    return [
      this.addColumn({
        schema: 'public',
        table: 'course',
        column: col('deadlineWeekday', 'int4', { codecRef: { codecId: 'pg/int4@1' } }),
      }),
    ];
  }
}

MigrationCLI.run(import.meta.url, M);
