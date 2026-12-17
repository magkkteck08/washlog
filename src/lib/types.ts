export type SyncStatus = 'pending' | 'synced' | 'failed';
export type AccountType = 'cash' | 'bank' | 'savings';
export type TransactionType =
  | 'opening_balance'
  | 'income'
  | 'expense'
  | 'transfer'
  | 'adjustment';
export type IncomeSource = 'car_wash' | 'other';
export type AllocationRole = 'personal' | 'colleague' | 'business';
export type AllocationMode = 'percentage' | 'fixed';
export type CategoryKind = 'income' | 'expense';
export type AttachmentEntityType = 'car_wash' | 'expense' | 'income' | 'diary_entry';
export type AttachmentKind = 'photo' | 'receipt' | 'voice';
export type BackupFormat = 'json' | 'csv' | 'zip' | 'pdf';

export interface SyncFields {
  syncStatus: SyncStatus;
  version: number;
  isDeleted: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface Profile extends SyncFields {
  id: string;
  displayName: string;
  currency: 'NGN';
  timezone: 'Africa/Lagos';
  workStartDate?: string; // YYYY-MM-DD
}

export interface Account extends SyncFields {
  id: string;
  name: string;
  type: AccountType;
  currency: 'NGN';
  isActive: boolean;
}

export interface LedgerTransaction extends SyncFields {
  id: string;
  type: TransactionType;
  /** Positive integer kobo for opening_balance, income, expense, transfer. Signed integer kobo for adjustment. */
  amountKobo: number;
  /** Target/affected account for opening_balance, income, expense, adjustment. */
  accountId?: string;
  /** Source account for transfer. */
  fromAccountId?: string;
  /** Destination account for transfer. */
  toAccountId?: string;
  source?: IncomeSource;
  description: string;
  effectiveDate: string; // YYYY-MM-DD (Africa/Lagos)
  effectiveTime: string; // HH:mm (Africa/Lagos)
  occurredAt: string;    // ISO timestamp
  linkedEntityType?: 'car_wash' | 'expense' | 'reconciliation';
  linkedEntityId?: string;
  note?: string;
}

export interface AllocationLineInput {
  role: AllocationRole;
  label: string;
  percentage: number;
}

export interface AllocationTemplate extends SyncFields {
  id: string;
  name: string;
  mode: AllocationMode;
  splits: AllocationLineInput[];
  isDefault: boolean;
  isActive: boolean;
}

export interface CarWash extends SyncFields {
  id: string;
  vehicle: string;
  vehicleModel?: string;
  registration?: string;
  serviceType: string;
  totalAmountKobo: number;
  receivingAccountId: string;
  templateId?: string;
  templateNameSnapshot: string;
  allocationMode: AllocationMode;
  customer?: string;
  notes?: string;
  effectiveDate: string;
  effectiveTime: string;
  occurredAt: string;
}

export interface Allocation extends SyncFields {
  id: string;
  carWashId: string;
  role: AllocationRole;
  label: string;
  amountKobo: number;
  percentageSnapshot: number;
  effectiveDate: string;
}

export interface Category extends SyncFields {
  id: string;
  kind: CategoryKind;
  name: string;
  description?: string;
  isDefault: boolean;
  isActive: boolean;
}

export interface ExpenseMeta extends SyncFields {
  id: string;
  transactionId: string;
  categoryId: string;
  categoryNameSnapshot: string;
  linkedEarningDate?: string; // YYYY-MM-DD
  effectiveDate: string;
}

export interface SavingsGoal extends SyncFields {
  id: string;
  minDailyKobo: number;
  preferredDailyKobo: number;
  effectiveFrom: string; // YYYY-MM-DD
  isActive: boolean;
}

export interface DiaryEntry extends SyncFields {
  id: string;
  effectiveDate: string;
  title?: string;
  content: string;
  mood?: string;
}

export interface Attachment extends SyncFields {
  id: string;
  entityType: AttachmentEntityType;
  entityId: string;
  kind: AttachmentKind;
  mimeType: string;
  localBlob?: Blob;
  remotePath?: string;
  sizeBytes: number;
  caption?: string;
}

export interface Reconciliation extends SyncFields {
  id: string;
  accountId: string;
  effectiveDate: string;
  expectedKobo: number;
  actualKobo: number;
  differenceKobo: number;
  status: 'matched' | 'shortage' | 'surplus';
  reason?: string;
  adjustmentTransactionId?: string;
}

export interface SyncMetadata {
  id: string;
  lastSuccessfulSyncAt?: string;
  lastAttemptedSyncAt?: string;
  lastError?: string;
  pendingCount: number;
}

export interface BackupRecord {
  id: string;
  createdAt: string;
  format: BackupFormat;
  status: 'verified' | 'failed';
  recordCount: number;
  sizeBytes: number;
  checksum?: string;
  error?: string;
}