CREATE TABLE "SalonappySyncJob" (
    "id" TEXT NOT NULL,
    "businessId" TEXT NOT NULL,
    "status" VARCHAR(16) NOT NULL DEFAULT 'queued',
    "phase" VARCHAR(32) NOT NULL DEFAULT 'starting',
    "cursor" JSONB NOT NULL DEFAULT '{}'::jsonb,
    "progress" INTEGER NOT NULL DEFAULT 0,
    "leaseToken" VARCHAR(128),
    "leaseExpiresAt" TIMESTAMP(3),
    "retryCount" INTEGER NOT NULL DEFAULT 0,
    "lastErrorCode" VARCHAR(64),
    "lastErrorMessage" VARCHAR(256),
    "completionSummary" VARCHAR(512),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "startedAt" TIMESTAMP(3),
    "completedAt" TIMESTAMP(3),

    CONSTRAINT "SalonappySyncJob_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "SalonappySyncJob_businessId_fkey" FOREIGN KEY ("businessId") REFERENCES "Business"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "SalonappySyncJob_status_check" CHECK ("status" IN ('queued', 'running', 'succeeded', 'failed', 'cancelled')),
    CONSTRAINT "SalonappySyncJob_progress_check" CHECK ("progress" BETWEEN 0 AND 100),
    CONSTRAINT "SalonappySyncJob_retryCount_check" CHECK ("retryCount" >= 0)
);

CREATE INDEX "SalonappySyncJob_businessId_createdAt_idx"
    ON "SalonappySyncJob"("businessId", "createdAt" DESC);
CREATE INDEX "SalonappySyncJob_status_leaseExpiresAt_idx"
    ON "SalonappySyncJob"("status", "leaseExpiresAt");
CREATE UNIQUE INDEX "SalonappySyncJob_one_active_per_business_idx"
    ON "SalonappySyncJob"("businessId")
    WHERE "status" IN ('queued', 'running');
