CREATE TYPE "public"."timetable_slot_type" AS ENUM('CLASS', 'SHORT_BREAK', 'LONG_BREAK');--> statement-breakpoint
ALTER TABLE "timeTableSlotsTable" ALTER COLUMN "subjectAllocationId" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "timeTableSlotsTable" ADD COLUMN "slotType" timetable_slot_type DEFAULT 'CLASS' NOT NULL;--> statement-breakpoint
ALTER TABLE "timeTableSlotsTable" ADD COLUMN "label" varchar(80);