-- AlterTable
ALTER TABLE "Sheet" ADD COLUMN     "rowCount" INTEGER NOT NULL DEFAULT 1000,
ADD COLUMN     "version" INTEGER NOT NULL DEFAULT 0;

-- CreateTable
CREATE TABLE "SheetRow" (
    "sheetId" UUID NOT NULL,
    "position" INTEGER NOT NULL,
    "cells" JSONB NOT NULL,

    CONSTRAINT "SheetRow_pkey" PRIMARY KEY ("sheetId","position")
);

-- CreateTable
CREATE TABLE "Operation" (
    "sheetId" UUID NOT NULL,
    "version" INTEGER NOT NULL,
    "operationId" UUID NOT NULL,
    "authorId" UUID NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "change" JSONB NOT NULL,
    "previous" JSONB NOT NULL,

    CONSTRAINT "Operation_pkey" PRIMARY KEY ("sheetId","version")
);

-- CreateIndex
CREATE UNIQUE INDEX "Operation_sheetId_operationId_key" ON "Operation"("sheetId", "operationId");

-- AddForeignKey
ALTER TABLE "SheetRow" ADD CONSTRAINT "SheetRow_sheetId_fkey" FOREIGN KEY ("sheetId") REFERENCES "Sheet"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Operation" ADD CONSTRAINT "Operation_sheetId_fkey" FOREIGN KEY ("sheetId") REFERENCES "Sheet"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Operation" ADD CONSTRAINT "Operation_authorId_fkey" FOREIGN KEY ("authorId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

