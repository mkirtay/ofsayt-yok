-- CreateTable
CREATE TABLE "PushSnapshot" (
    "key" TEXT NOT NULL,
    "data" JSONB NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PushSnapshot_pkey" PRIMARY KEY ("key")
);

-- CreateTable
CREATE TABLE "PushEvent" (
    "key" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "notice" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "cancelled" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "PushEvent_pkey" PRIMARY KEY ("key")
);

-- CreateTable
CREATE TABLE "PushDelivery" (
    "eventKey" TEXT NOT NULL,
    "tokenId" TEXT NOT NULL,
    "owner" TEXT NOT NULL,
    "state" TEXT NOT NULL DEFAULT 'pending',
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "availableAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lease" TEXT,
    "expiresAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PushDelivery_pkey" PRIMARY KEY ("eventKey","tokenId")
);

-- CreateIndex
CREATE INDEX "PushSnapshot_updatedAt_idx" ON "PushSnapshot"("updatedAt");

-- CreateIndex
CREATE INDEX "PushEvent_expiresAt_idx" ON "PushEvent"("expiresAt");

-- CreateIndex
CREATE INDEX "PushDelivery_state_availableAt_idx" ON "PushDelivery"("state", "availableAt");

-- CreateIndex
CREATE INDEX "PushDelivery_tokenId_idx" ON "PushDelivery"("tokenId");

-- AddForeignKey
ALTER TABLE "PushDelivery" ADD CONSTRAINT "PushDelivery_eventKey_fkey" FOREIGN KEY ("eventKey") REFERENCES "PushEvent"("key") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PushDelivery" ADD CONSTRAINT "PushDelivery_tokenId_fkey" FOREIGN KEY ("tokenId") REFERENCES "PushToken"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "PushSnapshot" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "PushEvent" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "PushDelivery" ENABLE ROW LEVEL SECURITY;
