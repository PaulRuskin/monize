export const UNASSIGNED_OWNER_ID = 'unassigned';

export interface Owner {
  id: string;
  userId: string;
  name: string;
  color: string | null;
  icon: string | null;
  sortOrder: number;
  accountCount?: number;
  createdAt: string;
  updatedAt: string;
}

export interface AccountOwnership {
  ownerId: string;
  ownerName: string;
  ownerColor: string | null;
  ownerIcon: string | null;
  sharePercent: number;
}

export interface AccountOwnershipInput {
  ownerId: string;
  sharePercent: number;
}

export interface CreateOwnerData {
  name: string;
  color?: string | null;
  icon?: string | null;
  sortOrder?: number;
}

export type UpdateOwnerData = Partial<CreateOwnerData>;

export interface DeleteOwnerData {
  reassignToOwnerId?: string | null;
  clearUnassigned?: boolean;
}
