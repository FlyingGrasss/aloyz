import type { Prisma } from "@prisma/client";

export const BUSINESS_JSON_REVISION_CONFLICT_CODE =
  "BUSINESS_REVISION_CONFLICT" as const;

export class BusinessJsonRevisionConflict extends Error {
  readonly code = BUSINESS_JSON_REVISION_CONFLICT_CODE;

  constructor() {
    super("Business data changed. Reload and try again.");
    this.name = "BusinessJsonRevisionConflict";
  }
}

export type LockedBusinessJson = {
  customers: Prisma.JsonValue;
  promotions: Prisma.JsonValue;
  checkouts: Prisma.JsonValue;
  services: Prisma.JsonValue;
  staff: Prisma.JsonValue;
  jsonRevision: number;
};

type BusinessJsonTransaction = Pick<Prisma.TransactionClient, "$queryRaw" | "business">;

export async function lockBusinessJson(
  tx: BusinessJsonTransaction,
  businessId: string,
): Promise<LockedBusinessJson | null> {
  await tx.$queryRaw`SELECT id FROM "Business" WHERE id = ${businessId} FOR UPDATE`;
  return tx.business.findUnique({
    where: { id: businessId },
    select: {
      customers: true,
      promotions: true,
      checkouts: true,
      services: true,
      staff: true,
      jsonRevision: true,
    },
  });
}

export function assertBusinessJsonRevision(
  expectedRevision: unknown,
  currentRevision: number,
): asserts expectedRevision is number {
  if (
    typeof expectedRevision !== "number" ||
    !Number.isSafeInteger(expectedRevision) ||
    expectedRevision < 0 ||
    expectedRevision !== currentRevision
  ) {
    throw new BusinessJsonRevisionConflict();
  }
}

export function incrementBusinessJsonRevision(
  currentRevision: number,
): number {
  return currentRevision + 1;
}
