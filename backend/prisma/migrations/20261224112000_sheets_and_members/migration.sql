-- CreateEnum
CREATE TYPE "SheetRole" AS ENUM ('OWNER', 'EDITOR', 'VIEWER');

-- CreateTable
CREATE TABLE "Sheet" (
    "id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "Sheet_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SheetMember" (
    "sheetId" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "role" "SheetRole" NOT NULL,

    CONSTRAINT "SheetMember_pkey" PRIMARY KEY ("sheetId","userId")
);

-- CreateIndex
CREATE INDEX "SheetMember_userId_idx" ON "SheetMember"("userId");

-- AddForeignKey
ALTER TABLE "SheetMember" ADD CONSTRAINT "SheetMember_sheetId_fkey" FOREIGN KEY ("sheetId") REFERENCES "Sheet"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SheetMember" ADD CONSTRAINT "SheetMember_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

