ALTER TABLE "Business"
ADD COLUMN "jsonRevision" INTEGER NOT NULL DEFAULT 0;

ALTER TABLE "Business"
ADD CONSTRAINT "Business_jsonRevision_check" CHECK ("jsonRevision" >= 0);

CREATE TABLE "SalonappySyncStage" (
    "id" TEXT NOT NULL,
    "jobId" TEXT NOT NULL,
    "kind" VARCHAR(32) NOT NULL,
    "sourceId" VARCHAR(128) NOT NULL,
    "payload" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SalonappySyncStage_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "SalonappySyncStage_jobId_fkey" FOREIGN KEY ("jobId") REFERENCES "SalonappySyncJob"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "SalonappySyncStage_kind_check" CHECK ("kind" IN ('booking_page', 'booking_detail', 'booking_cancel_check', 'package_group', 'package_payment', 'appointment_input'))
);

CREATE UNIQUE INDEX "SalonappySyncStage_jobId_kind_sourceId_key"
    ON "SalonappySyncStage"("jobId", "kind", "sourceId");
CREATE INDEX "SalonappySyncStage_jobId_kind_idx"
    ON "SalonappySyncStage"("jobId", "kind");
CREATE INDEX "SalonappySyncStage_jobId_sourceId_idx"
    ON "SalonappySyncStage"("jobId", "sourceId");
