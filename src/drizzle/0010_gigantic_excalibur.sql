CREATE TYPE "public"."certificate_status" AS ENUM('ISSUED', 'REVOKED');--> statement-breakpoint
CREATE TYPE "public"."certificate_type" AS ENUM('BONAFIDE', 'TRANSFER', 'CHARACTER', 'STUDY', 'CUSTOM');--> statement-breakpoint
CREATE TYPE "public"."notice_audience" AS ENUM('ALL', 'TEACHERS', 'STAFF', 'STUDENTS', 'PARENTS', 'CLASS');--> statement-breakpoint
CREATE TYPE "public"."notice_priority" AS ENUM('NORMAL', 'IMPORTANT', 'URGENT');--> statement-breakpoint
CREATE TYPE "public"."payroll_payment_mode" AS ENUM('BANK_TRANSFER', 'CHEQUE', 'CASH', 'UPI');--> statement-breakpoint
CREATE TYPE "public"."payroll_run_status" AS ENUM('DRAFT', 'PROCESSED', 'PAID');--> statement-breakpoint
CREATE TYPE "public"."payslip_status" AS ENUM('PENDING', 'PAID');--> statement-breakpoint
CREATE TABLE "certificateTemplatesTable" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "certificateTemplatesTable_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"instituteId" integer NOT NULL,
	"name" varchar(120) NOT NULL,
	"certificateType" "certificate_type" DEFAULT 'BONAFIDE' NOT NULL,
	"title" varchar(160) NOT NULL,
	"bodyTemplate" text NOT NULL,
	"isActive" boolean DEFAULT true NOT NULL,
	"createdAt" timestamp DEFAULT now() NOT NULL,
	"updatedAt" timestamp
);
--> statement-breakpoint
CREATE TABLE "homeworkTable" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "homeworkTable_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"instituteId" integer NOT NULL,
	"academicYearId" integer NOT NULL,
	"classId" integer NOT NULL,
	"sectionId" integer,
	"classSubjectId" integer NOT NULL,
	"title" varchar(180) NOT NULL,
	"description" text NOT NULL,
	"dueDate" date NOT NULL,
	"attachmentUrl" text,
	"attachmentName" varchar(200),
	"referenceLink" text,
	"assignedBy" uuid,
	"createdAt" timestamp DEFAULT now() NOT NULL,
	"updatedAt" timestamp
);
--> statement-breakpoint
CREATE TABLE "issuedCertificatesTable" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "issuedCertificatesTable_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"instituteId" integer NOT NULL,
	"studentId" integer NOT NULL,
	"templateId" integer,
	"certificateNo" varchar(60) NOT NULL,
	"certificateType" "certificate_type" NOT NULL,
	"title" varchar(160) NOT NULL,
	"renderedBody" text NOT NULL,
	"purpose" varchar(200),
	"remarks" text,
	"status" "certificate_status" DEFAULT 'ISSUED' NOT NULL,
	"issuedDate" date NOT NULL,
	"issuedBy" uuid,
	"revokedAt" timestamp,
	"revokeReason" text,
	"createdAt" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "issuedCertificatesTable_certificateNo_unique" UNIQUE("certificateNo")
);
--> statement-breakpoint
CREATE TABLE "noticesTable" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "noticesTable_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"instituteId" integer NOT NULL,
	"title" varchar(180) NOT NULL,
	"content" text NOT NULL,
	"audience" "notice_audience" DEFAULT 'ALL' NOT NULL,
	"targetClassId" integer,
	"priority" "notice_priority" DEFAULT 'NORMAL' NOT NULL,
	"isPinned" boolean DEFAULT false NOT NULL,
	"isPublished" boolean DEFAULT true NOT NULL,
	"publishDate" date NOT NULL,
	"expiresAt" date,
	"createdBy" uuid,
	"createdAt" timestamp DEFAULT now() NOT NULL,
	"updatedAt" timestamp
);
--> statement-breakpoint
CREATE TABLE "payrollRunsTable" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "payrollRunsTable_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"instituteId" integer NOT NULL,
	"month" varchar(7) NOT NULL,
	"totalGross" numeric(12, 2) DEFAULT '0.00' NOT NULL,
	"totalDeductions" numeric(12, 2) DEFAULT '0.00' NOT NULL,
	"totalNet" numeric(12, 2) DEFAULT '0.00' NOT NULL,
	"staffCount" integer DEFAULT 0 NOT NULL,
	"status" "payroll_run_status" DEFAULT 'PROCESSED' NOT NULL,
	"notes" text,
	"processedBy" uuid,
	"processedAt" timestamp DEFAULT now() NOT NULL,
	"createdAt" timestamp DEFAULT now() NOT NULL,
	"updatedAt" timestamp
);
--> statement-breakpoint
CREATE TABLE "payslipsTable" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "payslipsTable_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"instituteId" integer NOT NULL,
	"payrollRunId" integer NOT NULL,
	"staffId" integer NOT NULL,
	"payslipNo" varchar(60) NOT NULL,
	"basicSalary" numeric(10, 2) DEFAULT '0.00' NOT NULL,
	"hra" numeric(10, 2) DEFAULT '0.00' NOT NULL,
	"da" numeric(10, 2) DEFAULT '0.00' NOT NULL,
	"otherAllowances" numeric(10, 2) DEFAULT '0.00' NOT NULL,
	"grossSalary" numeric(10, 2) DEFAULT '0.00' NOT NULL,
	"pfDeduction" numeric(10, 2) DEFAULT '0.00' NOT NULL,
	"taxDeduction" numeric(10, 2) DEFAULT '0.00' NOT NULL,
	"otherDeductions" numeric(10, 2) DEFAULT '0.00' NOT NULL,
	"totalDeductions" numeric(10, 2) DEFAULT '0.00' NOT NULL,
	"netSalary" numeric(10, 2) DEFAULT '0.00' NOT NULL,
	"status" "payslip_status" DEFAULT 'PENDING' NOT NULL,
	"paymentMode" "payroll_payment_mode",
	"paymentReference" varchar(120),
	"paidAt" timestamp,
	"paidBy" uuid,
	"remarks" text,
	"createdAt" timestamp DEFAULT now() NOT NULL,
	"updatedAt" timestamp,
	CONSTRAINT "payslipsTable_payslipNo_unique" UNIQUE("payslipNo")
);
--> statement-breakpoint
CREATE TABLE "salaryStructuresTable" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "salaryStructuresTable_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"instituteId" integer NOT NULL,
	"staffId" integer NOT NULL,
	"basicSalary" numeric(10, 2) DEFAULT '0.00' NOT NULL,
	"hra" numeric(10, 2) DEFAULT '0.00' NOT NULL,
	"da" numeric(10, 2) DEFAULT '0.00' NOT NULL,
	"otherAllowances" numeric(10, 2) DEFAULT '0.00' NOT NULL,
	"pfDeduction" numeric(10, 2) DEFAULT '0.00' NOT NULL,
	"taxDeduction" numeric(10, 2) DEFAULT '0.00' NOT NULL,
	"otherDeductions" numeric(10, 2) DEFAULT '0.00' NOT NULL,
	"effectiveFrom" date,
	"updatedBy" uuid,
	"createdAt" timestamp DEFAULT now() NOT NULL,
	"updatedAt" timestamp
);
--> statement-breakpoint
ALTER TABLE "certificateTemplatesTable" ADD CONSTRAINT "certificateTemplatesTable_instituteId_instituteProfileTable_id_fk" FOREIGN KEY ("instituteId") REFERENCES "public"."instituteProfileTable"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "homeworkTable" ADD CONSTRAINT "homeworkTable_instituteId_instituteProfileTable_id_fk" FOREIGN KEY ("instituteId") REFERENCES "public"."instituteProfileTable"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "homeworkTable" ADD CONSTRAINT "homeworkTable_academicYearId_academicYearsTable_id_fk" FOREIGN KEY ("academicYearId") REFERENCES "public"."academicYearsTable"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "homeworkTable" ADD CONSTRAINT "homeworkTable_classId_classesTable_id_fk" FOREIGN KEY ("classId") REFERENCES "public"."classesTable"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "homeworkTable" ADD CONSTRAINT "homeworkTable_sectionId_sectionsTable_id_fk" FOREIGN KEY ("sectionId") REFERENCES "public"."sectionsTable"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "homeworkTable" ADD CONSTRAINT "homeworkTable_classSubjectId_classSubjectsTable_id_fk" FOREIGN KEY ("classSubjectId") REFERENCES "public"."classSubjectsTable"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "homeworkTable" ADD CONSTRAINT "homeworkTable_assignedBy_users_id_fk" FOREIGN KEY ("assignedBy") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "issuedCertificatesTable" ADD CONSTRAINT "issuedCertificatesTable_instituteId_instituteProfileTable_id_fk" FOREIGN KEY ("instituteId") REFERENCES "public"."instituteProfileTable"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "issuedCertificatesTable" ADD CONSTRAINT "issuedCertificatesTable_studentId_studentsTable_id_fk" FOREIGN KEY ("studentId") REFERENCES "public"."studentsTable"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "issuedCertificatesTable" ADD CONSTRAINT "issuedCertificatesTable_templateId_certificateTemplatesTable_id_fk" FOREIGN KEY ("templateId") REFERENCES "public"."certificateTemplatesTable"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "issuedCertificatesTable" ADD CONSTRAINT "issuedCertificatesTable_issuedBy_users_id_fk" FOREIGN KEY ("issuedBy") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "noticesTable" ADD CONSTRAINT "noticesTable_instituteId_instituteProfileTable_id_fk" FOREIGN KEY ("instituteId") REFERENCES "public"."instituteProfileTable"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "noticesTable" ADD CONSTRAINT "noticesTable_targetClassId_classesTable_id_fk" FOREIGN KEY ("targetClassId") REFERENCES "public"."classesTable"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "noticesTable" ADD CONSTRAINT "noticesTable_createdBy_users_id_fk" FOREIGN KEY ("createdBy") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payrollRunsTable" ADD CONSTRAINT "payrollRunsTable_instituteId_instituteProfileTable_id_fk" FOREIGN KEY ("instituteId") REFERENCES "public"."instituteProfileTable"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payrollRunsTable" ADD CONSTRAINT "payrollRunsTable_processedBy_users_id_fk" FOREIGN KEY ("processedBy") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payslipsTable" ADD CONSTRAINT "payslipsTable_instituteId_instituteProfileTable_id_fk" FOREIGN KEY ("instituteId") REFERENCES "public"."instituteProfileTable"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payslipsTable" ADD CONSTRAINT "payslipsTable_payrollRunId_payrollRunsTable_id_fk" FOREIGN KEY ("payrollRunId") REFERENCES "public"."payrollRunsTable"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payslipsTable" ADD CONSTRAINT "payslipsTable_staffId_staffTable_id_fk" FOREIGN KEY ("staffId") REFERENCES "public"."staffTable"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payslipsTable" ADD CONSTRAINT "payslipsTable_paidBy_users_id_fk" FOREIGN KEY ("paidBy") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "salaryStructuresTable" ADD CONSTRAINT "salaryStructuresTable_instituteId_instituteProfileTable_id_fk" FOREIGN KEY ("instituteId") REFERENCES "public"."instituteProfileTable"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "salaryStructuresTable" ADD CONSTRAINT "salaryStructuresTable_staffId_staffTable_id_fk" FOREIGN KEY ("staffId") REFERENCES "public"."staffTable"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "salaryStructuresTable" ADD CONSTRAINT "salaryStructuresTable_updatedBy_users_id_fk" FOREIGN KEY ("updatedBy") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "uq_cert_template_inst_name" ON "certificateTemplatesTable" USING btree ("instituteId","name");--> statement-breakpoint
CREATE INDEX "idx_homework_inst_class_due" ON "homeworkTable" USING btree ("instituteId","classId","dueDate");--> statement-breakpoint
CREATE INDEX "idx_issued_cert_inst_student" ON "issuedCertificatesTable" USING btree ("instituteId","studentId");--> statement-breakpoint
CREATE INDEX "idx_notices_inst_pub" ON "noticesTable" USING btree ("instituteId","isPublished","publishDate");--> statement-breakpoint
CREATE UNIQUE INDEX "uq_payroll_run_inst_month" ON "payrollRunsTable" USING btree ("instituteId","month");--> statement-breakpoint
CREATE INDEX "idx_payroll_run_inst" ON "payrollRunsTable" USING btree ("instituteId");--> statement-breakpoint
CREATE UNIQUE INDEX "uq_payslip_run_staff" ON "payslipsTable" USING btree ("payrollRunId","staffId");--> statement-breakpoint
CREATE INDEX "idx_payslip_inst_staff" ON "payslipsTable" USING btree ("instituteId","staffId");--> statement-breakpoint
CREATE UNIQUE INDEX "uq_salary_structure_staff" ON "salaryStructuresTable" USING btree ("staffId");--> statement-breakpoint
CREATE INDEX "idx_salary_structure_inst" ON "salaryStructuresTable" USING btree ("instituteId");