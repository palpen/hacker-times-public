export type RecoveryCandidate = {
  generatedAt: string;
  basePublicationVersion: string;
  baseRevision: number;
};

export type RecoveryReplacement = { version: string; generatedAt: string };

export type BudgetLimitHit = { period: string; limitMicroUsd: number };
export type BudgetLimitHits = { daily?: BudgetLimitHit; monthly?: BudgetLimitHit };

export type PublisherRecoveryStatus = {
  budgetLimitHits?: BudgetLimitHits;
  candidate: RecoveryCandidate | null;
  safetyHoldAt: string | null;
  recovery: { id: string; replacement: RecoveryReplacement | null } | null;
};
