import Dexie, { type Table } from 'dexie';
import type {
  Account,
  Allocation,
  AllocationTemplate,
  Attachment,
  BackupRecord,
  CarWash,
  Category,
  DiaryEntry,
  ExpenseMeta,
  LedgerTransaction,
  Profile,
  Reconciliation,
  SavingsGoal,
  SyncMetadata,
} from '@/lib/types';

export class WashLogDB extends Dexie {
  profiles!: Table<Profile, string>;
  accounts!: Table<Account, string>;
  transactions!: Table<LedgerTransaction, string>;
  car_washes!: Table<CarWash, string>;
  allocations!: Table<Allocation, string>;
  allocation_templates!: Table<AllocationTemplate, string>;
  expenses!: Table<ExpenseMeta, string>;
  savings_goals!: Table<SavingsGoal, string>;
  diary_entries!: Table<DiaryEntry, string>;
  attachments!: Table<Attachment, string>;
  reconciliations!: Table<Reconciliation, string>;
  sync_metadata!: Table<SyncMetadata, string>;
  backup_history!: Table<BackupRecord, string>;
  categories!: Table<Category, string>;

  constructor(name = 'washlog_db') {
    super(name);
    this.version(1).stores({
      profiles: 'id, syncStatus',
      accounts: 'id, type, syncStatus',
      transactions:
        'id, type, accountId, fromAccountId, toAccountId, effectiveDate, source, linkedEntityId, syncStatus',
      car_washes: 'id, effectiveDate, vehicle, serviceType, syncStatus',
      allocations: 'id, carWashId, role, effectiveDate, syncStatus',
      allocation_templates: 'id, name, mode, syncStatus',
      expenses: 'id, transactionId, categoryId, effectiveDate, syncStatus',
      savings_goals: 'id, effectiveFrom, syncStatus',
      diary_entries: 'id, effectiveDate, syncStatus',
      attachments: 'id, entityType, entityId, kind, syncStatus',
      reconciliations: 'id, accountId, effectiveDate, syncStatus',
      sync_metadata: 'id',
      backup_history: 'id, createdAt, format, status',
      categories: 'id, kind, name, syncStatus',
    });
  }
}

export const db = new WashLogDB();