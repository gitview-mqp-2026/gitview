#!/usr/bin/env -S node
import type { Contract as Start } from '../../snapshots/1f6045099ed65349ccb7f3165e98944ded25ceb55cc1b093d2f115032bcbf47a/contract';
import startContract from '../../snapshots/1f6045099ed65349ccb7f3165e98944ded25ceb55cc1b093d2f115032bcbf47a/contract.json' with { type: 'json' };
import type { Contract as End } from '../../snapshots/397eec512506fb6fe9c821dc5d82401fcb2667d09b099ecc02689d11cd2f6b9a/contract';
import endContract from '../../snapshots/397eec512506fb6fe9c821dc5d82401fcb2667d09b099ecc02689d11cd2f6b9a/contract.json' with { type: 'json' };
import { Migration, MigrationCLI, col, primaryKey } from '@prisma/orm-postgres/migration';

export default class M extends Migration<Start, End> {
  override readonly startContractJson = startContract;
  override readonly endContractJson = endContract;

  override get operations() {
    return [
      this.createTable({
        schema: 'public',
        table: 'commitBranch',
        columns: [
          col('branchName', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('commitHash', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('teamID', 'int4', { notNull: true, codecRef: { codecId: 'pg/int4@1' } }),
        ],
        constraints: [primaryKey(['teamID', 'branchName', 'commitHash'])],
      }),
      this.createTable({
        schema: 'public',
        table: 'repositoryBranch',
        columns: [
          col('ingestedAt', 'timestamptz', {
            notNull: true,
            codecRef: { codecId: 'pg/timestamptz-temporal@1' },
          }),
          col('name', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('teamID', 'int4', { notNull: true, codecRef: { codecId: 'pg/int4@1' } }),
          col('tipHash', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
        ],
        constraints: [primaryKey(['teamID', 'name'])],
      }),
      this.createTable({
        schema: 'public',
        table: 'studentAlias',
        columns: [
          col('identity', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('teamID', 'int4', { notNull: true, codecRef: { codecId: 'pg/int4@1' } }),
          col('userID', 'int4', { notNull: true, codecRef: { codecId: 'pg/int4@1' } }),
        ],
        constraints: [primaryKey(['teamID', 'identity'])],
      }),
      this.createIndex({
        schema: 'public',
        table: 'commitBranch',
        index: 'commitBranch_commitHash_idx_a57efd78',
        columns: ['commitHash'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'commitBranch',
        index: 'commitBranch_teamID_branchName_idx_53fd2c22',
        columns: ['teamID', 'branchName'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'repositoryBranch',
        index: 'repositoryBranch_teamID_idx_fe196944',
        columns: ['teamID'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'studentAlias',
        index: 'studentAlias_userID_idx_d00403d7',
        columns: ['userID'],
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'commitBranch',
        foreignKey: {
          name: 'commitBranch_teamID_branchName_fkey',
          columns: ['teamID', 'branchName'],
          references: { schema: 'public', table: 'repositoryBranch', columns: ['teamID', 'name'] },
          onDelete: 'cascade',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'commitBranch',
        foreignKey: {
          name: 'commitBranch_commitHash_fkey',
          columns: ['commitHash'],
          references: { schema: 'public', table: 'commit', columns: ['commitHash'] },
          onDelete: 'cascade',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'repositoryBranch',
        foreignKey: {
          name: 'repositoryBranch_teamID_fkey',
          columns: ['teamID'],
          references: { schema: 'public', table: 'repository', columns: ['teamID'] },
          onDelete: 'cascade',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'studentAlias',
        foreignKey: {
          name: 'studentAlias_userID_fkey',
          columns: ['userID'],
          references: { schema: 'public', table: 'student', columns: ['userID'] },
          onDelete: 'cascade',
        },
      }),
    ];
  }
}

MigrationCLI.run(import.meta.url, M);
