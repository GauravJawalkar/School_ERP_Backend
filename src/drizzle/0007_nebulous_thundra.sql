CREATE TYPE "public"."studentDailyAttendanceStatus" AS ENUM('PRESENT', 'ABSENT', 'LATE', 'EXCUSED', 'HALF_DAY');--> statement-breakpoint
CREATE TABLE "studentDailyAttendanceTable" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "studentDailyAttendanceTable_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"instituteId" integer NOT NULL,
	"academicYearId" integer NOT NULL,
	"classId" integer NOT NULL,
	"sectionId" integer,
	"studentId" integer NOT NULL,
	"date" date NOT NULL,
	"status" "studentDailyAttendanceStatus" NOT NULL,
	"remarks" text,
	"markedBy" uuid,
	"createdAt" timestamp DEFAULT now() NOT NULL,
	"updatedAt" timestamp
);
--> statement-breakpoint
ALTER TABLE "timeTableSlotsTable" ADD COLUMN "instituteId" integer;--> statement-breakpoint
ALTER TABLE "timeTableSlotsTable" ADD COLUMN "academicYearId" integer;--> statement-breakpoint
ALTER TABLE "timeTableSlotsTable" ADD COLUMN "roomNumber" varchar(30);--> statement-breakpoint
ALTER TABLE "timeTableSlotsTable" ADD COLUMN "createdAt" timestamp DEFAULT now() NOT NULL;--> statement-breakpoint
ALTER TABLE "timeTableSlotsTable" ADD COLUMN "updatedAt" timestamp;--> statement-breakpoint
ALTER TABLE "studentDailyAttendanceTable" ADD CONSTRAINT "studentDailyAttendanceTable_instituteId_instituteProfileTable_id_fk" FOREIGN KEY ("instituteId") REFERENCES "public"."instituteProfileTable"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "studentDailyAttendanceTable" ADD CONSTRAINT "studentDailyAttendanceTable_academicYearId_academicYearsTable_id_fk" FOREIGN KEY ("academicYearId") REFERENCES "public"."academicYearsTable"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "studentDailyAttendanceTable" ADD CONSTRAINT "studentDailyAttendanceTable_classId_classesTable_id_fk" FOREIGN KEY ("classId") REFERENCES "public"."classesTable"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "studentDailyAttendanceTable" ADD CONSTRAINT "studentDailyAttendanceTable_sectionId_sectionsTable_id_fk" FOREIGN KEY ("sectionId") REFERENCES "public"."sectionsTable"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "studentDailyAttendanceTable" ADD CONSTRAINT "studentDailyAttendanceTable_studentId_studentsTable_id_fk" FOREIGN KEY ("studentId") REFERENCES "public"."studentsTable"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "studentDailyAttendanceTable" ADD CONSTRAINT "studentDailyAttendanceTable_markedBy_users_id_fk" FOREIGN KEY ("markedBy") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "uq_student_attendance_student_date" ON "studentDailyAttendanceTable" USING btree ("studentId","date");--> statement-breakpoint
CREATE INDEX "idx_student_attendance_lookup" ON "studentDailyAttendanceTable" USING btree ("instituteId","classId","sectionId","date");--> statement-breakpoint
CREATE INDEX "idx_student_attendance_year_date" ON "studentDailyAttendanceTable" USING btree ("instituteId","academicYearId","date");--> statement-breakpoint
ALTER TABLE "timeTableSlotsTable" ADD CONSTRAINT "timeTableSlotsTable_instituteId_instituteProfileTable_id_fk" FOREIGN KEY ("instituteId") REFERENCES "public"."instituteProfileTable"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "timeTableSlotsTable" ADD CONSTRAINT "timeTableSlotsTable_academicYearId_academicYearsTable_id_fk" FOREIGN KEY ("academicYearId") REFERENCES "public"."academicYearsTable"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "idx_timetable_section_day" ON "timeTableSlotsTable" USING btree ("sectionId","dayOfWeek");--> statement-breakpoint
CREATE INDEX "idx_timetable_inst_day" ON "timeTableSlotsTable" USING btree ("instituteId","dayOfWeek");