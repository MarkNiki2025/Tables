-- AlterTable
ALTER TABLE "Sheet" ADD COLUMN     "columnWidths" JSONB NOT NULL DEFAULT '{}';

-- AlterTable
ALTER TABLE "Operation" ADD COLUMN     "previousLook" JSONB;
