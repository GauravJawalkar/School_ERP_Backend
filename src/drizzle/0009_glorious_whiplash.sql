CREATE TYPE "public"."exam_status" AS ENUM('DRAFT', 'SCHEDULED', 'ONGOING', 'COMPLETED', 'PUBLISHED');--> statement-breakpoint
CREATE TYPE "public"."exam_type" AS ENUM('UNIT_TEST', 'MID_TERM', 'FINAL', 'PRACTICAL', 'QUARTERLY', 'HALF_YEARLY', 'ANNUAL', 'CUSTOM');--> statement-breakpoint
CREATE TYPE "public"."marks_entry_status" AS ENUM('PRESENT', 'ABSENT', 'EXEMPT');--> statement-breakpoint
CREATE TYPE "public"."result_display_mode" AS ENUM('BOTH', 'GRADE', 'PERCENTAGE');--> statement-breakpoint
CREATE TABLE "examSchedulesTable" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "examSchedulesTable_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"instituteId" integer NOT NULL,
	"examId" integer NOT NULL,
	"classId" integer NOT NULL,
	"classSubjectId" integer NOT NULL,
	"examDate" date NOT NULL,
	"startTime" varchar(10),
	"endTime" varchar(10),
	"roomNumber" varchar(30),
	"maxMarks" integer DEFAULT 100 NOT NULL,
	"passingMarks" integer DEFAULT 33 NOT NULL,
	"isPublished" boolean DEFAULT false NOT NULL,
	"publishedAt" timestamp,
	"publishedBy" uuid,
	"createdAt" timestamp DEFAULT now() NOT NULL,
	"updatedAt" timestamp
);
--> statement-breakpoint
CREATE TABLE "examsTable" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "examsTable_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"instituteId" integer NOT NULL,
	"academicYearId" integer NOT NULL,
	"name" varchar(120) NOT NULL,
	"examType" "exam_type" DEFAULT 'MID_TERM' NOT NULL,
	"resultDisplayMode" "result_display_mode" DEFAULT 'BOTH' NOT NULL,
	"startDate" date NOT NULL,
	"endDate" date NOT NULL,
	"status" "exam_status" DEFAULT 'DRAFT' NOT NULL,
	"description" text,
	"createdBy" uuid,
	"createdAt" timestamp DEFAULT now() NOT NULL,
	"updatedAt" timestamp
);
--> statement-breakpoint
CREATE TABLE "gradingScalesTable" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "gradingScalesTable_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"instituteId" integer NOT NULL,
	"grade" varchar(10) NOT NULL,
	"minPercentage" numeric(5, 2) NOT NULL,
	"maxPercentage" numeric(5, 2) NOT NULL,
	"gradePoint" numeric(4, 2) DEFAULT '0.00' NOT NULL,
	"remarks" varchar(60),
	"isPass" boolean DEFAULT true NOT NULL,
	"createdAt" timestamp DEFAULT now() NOT NULL,
	"updatedAt" timestamp
);
--> statement-breakpoint
CREATE TABLE "marksTable" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "marksTable_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"instituteId" integer NOT NULL,
	"examScheduleId" integer NOT NULL,
	"studentId" integer NOT NULL,
	"marksObtained" numeric(6, 2),
	"entryStatus" "marks_entry_status" DEFAULT 'PRESENT' NOT NULL,
	"remarks" text,
	"enteredBy" uuid,
	"createdAt" timestamp DEFAULT now() NOT NULL,
	"updatedAt" timestamp
);
--> statement-breakpoint
ALTER TABLE "examSchedulesTable" ADD CONSTRAINT "examSchedulesTable_instituteId_instituteProfileTable_id_fk" FOREIGN KEY ("instituteId") REFERENCES "public"."instituteProfileTable"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "examSchedulesTable" ADD CONSTRAINT "examSchedulesTable_examId_examsTable_id_fk" FOREIGN KEY ("examId") REFERENCES "public"."examsTable"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "examSchedulesTable" ADD CONSTRAINT "examSchedulesTable_classId_classesTable_id_fk" FOREIGN KEY ("classId") REFERENCES "public"."classesTable"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "examSchedulesTable" ADD CONSTRAINT "examSchedulesTable_classSubjectId_classSubjectsTable_id_fk" FOREIGN KEY ("classSubjectId") REFERENCES "public"."classSubjectsTable"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "examSchedulesTable" ADD CONSTRAINT "examSchedulesTable_publishedBy_users_id_fk" FOREIGN KEY ("publishedBy") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "examsTable" ADD CONSTRAINT "examsTable_instituteId_instituteProfileTable_id_fk" FOREIGN KEY ("instituteId") REFERENCES "public"."instituteProfileTable"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "examsTable" ADD CONSTRAINT "examsTable_academicYearId_academicYearsTable_id_fk" FOREIGN KEY ("academicYearId") REFERENCES "public"."academicYearsTable"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "examsTable" ADD CONSTRAINT "examsTable_createdBy_users_id_fk" FOREIGN KEY ("createdBy") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "gradingScalesTable" ADD CONSTRAINT "gradingScalesTable_instituteId_instituteProfileTable_id_fk" FOREIGN KEY ("instituteId") REFERENCES "public"."instituteProfileTable"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "marksTable" ADD CONSTRAINT "marksTable_instituteId_instituteProfileTable_id_fk" FOREIGN KEY ("instituteId") REFERENCES "public"."instituteProfileTable"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "marksTable" ADD CONSTRAINT "marksTable_examScheduleId_examSchedulesTable_id_fk" FOREIGN KEY ("examScheduleId") REFERENCES "public"."examSchedulesTable"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "marksTable" ADD CONSTRAINT "marksTable_studentId_studentsTable_id_fk" FOREIGN KEY ("studentId") REFERENCES "public"."studentsTable"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "marksTable" ADD CONSTRAINT "marksTable_enteredBy_users_id_fk" FOREIGN KEY ("enteredBy") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "uq_exam_schedule_class_subject" ON "examSchedulesTable" USING btree ("examId","classId","classSubjectId");--> statement-breakpoint
CREATE INDEX "idx_exam_schedules_inst_exam" ON "examSchedulesTable" USING btree ("instituteId","examId");--> statement-breakpoint
CREATE UNIQUE INDEX "uq_exam_inst_year_name" ON "examsTable" USING btree ("instituteId","academicYearId","name");--> statement-breakpoint
CREATE INDEX "idx_exams_inst_year" ON "examsTable" USING btree ("instituteId","academicYearId");--> statement-breakpoint
CREATE UNIQUE INDEX "uq_grading_scale_inst_grade" ON "gradingScalesTable" USING btree ("instituteId","grade");--> statement-breakpoint
CREATE UNIQUE INDEX "uq_marks_schedule_student" ON "marksTable" USING btree ("examScheduleId","studentId");--> statement-breakpoint
CREATE INDEX "idx_marks_inst_student" ON "marksTable" USING btree ("instituteId","studentId");