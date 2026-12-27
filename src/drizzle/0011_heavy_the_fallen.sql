CREATE TYPE "public"."library_borrower_type" AS ENUM('STUDENT', 'STAFF');--> statement-breakpoint
CREATE TYPE "public"."library_fine_status" AS ENUM('NONE', 'UNPAID', 'PAID', 'WAIVED');--> statement-breakpoint
CREATE TYPE "public"."library_issue_status" AS ENUM('ISSUED', 'RETURNED', 'LOST');--> statement-breakpoint
CREATE TYPE "public"."vehicle_status" AS ENUM('ACTIVE', 'MAINTENANCE', 'INACTIVE');--> statement-breakpoint
CREATE TYPE "public"."vehicle_type" AS ENUM('BUS', 'VAN', 'MINI_BUS', 'OTHER');--> statement-breakpoint
CREATE TYPE "public"."message_thread_type" AS ENUM('DIRECT', 'BROADCAST');--> statement-breakpoint
CREATE TYPE "public"."visitor_purpose" AS ENUM('PARENT_MEETING', 'ADMISSION_INQUIRY', 'DELIVERY', 'VENDOR', 'OFFICIAL', 'OTHER');--> statement-breakpoint
CREATE TYPE "public"."visitor_status" AS ENUM('CHECKED_IN', 'CHECKED_OUT');--> statement-breakpoint
CREATE TABLE "libraryBooksTable" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "libraryBooksTable_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"instituteId" integer NOT NULL,
	"title" varchar(200) NOT NULL,
	"author" varchar(160) NOT NULL,
	"isbn" varchar(32),
	"category" varchar(80),
	"publisher" varchar(120),
	"publishYear" integer,
	"rackLocation" varchar(60),
	"totalCopies" integer DEFAULT 1 NOT NULL,
	"availableCopies" integer DEFAULT 1 NOT NULL,
	"unitPrice" numeric(10, 2),
	"isActive" boolean DEFAULT true NOT NULL,
	"createdAt" timestamp DEFAULT now() NOT NULL,
	"updatedAt" timestamp
);
--> statement-breakpoint
CREATE TABLE "libraryIssuesTable" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "libraryIssuesTable_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"instituteId" integer NOT NULL,
	"bookId" integer NOT NULL,
	"borrowerType" "library_borrower_type" DEFAULT 'STUDENT' NOT NULL,
	"studentId" integer,
	"staffId" integer,
	"issueDate" date NOT NULL,
	"dueDate" date NOT NULL,
	"returnDate" date,
	"status" "library_issue_status" DEFAULT 'ISSUED' NOT NULL,
	"fineAmount" numeric(10, 2) DEFAULT '0.00' NOT NULL,
	"fineStatus" "library_fine_status" DEFAULT 'NONE' NOT NULL,
	"fineNote" text,
	"issuedBy" uuid,
	"returnedTo" uuid,
	"remarks" text,
	"createdAt" timestamp DEFAULT now() NOT NULL,
	"updatedAt" timestamp
);
--> statement-breakpoint
CREATE TABLE "librarySettingsTable" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "librarySettingsTable_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"instituteId" integer NOT NULL,
	"finePerDay" numeric(10, 2) DEFAULT '5.00' NOT NULL,
	"maxFine" numeric(10, 2) DEFAULT '500.00' NOT NULL,
	"defaultLoanDays" integer DEFAULT 14 NOT NULL,
	"updatedAt" timestamp DEFAULT now(),
	CONSTRAINT "librarySettingsTable_instituteId_unique" UNIQUE("instituteId")
);
--> statement-breakpoint
CREATE TABLE "studentTransportTable" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "studentTransportTable_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"instituteId" integer NOT NULL,
	"academicYearId" integer NOT NULL,
	"studentId" integer NOT NULL,
	"routeId" integer NOT NULL,
	"stopId" integer,
	"assignedDate" date NOT NULL,
	"monthlyFeeOverride" numeric(10, 2),
	"isActive" boolean DEFAULT true NOT NULL,
	"createdAt" timestamp DEFAULT now() NOT NULL,
	"updatedAt" timestamp
);
--> statement-breakpoint
CREATE TABLE "transportRoutesTable" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "transportRoutesTable_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"instituteId" integer NOT NULL,
	"vehicleId" integer,
	"routeName" varchar(120) NOT NULL,
	"routeCode" varchar(32) NOT NULL,
	"startPoint" varchar(120) NOT NULL,
	"endPoint" varchar(120) NOT NULL,
	"monthlyFee" numeric(10, 2) DEFAULT '0.00' NOT NULL,
	"isActive" boolean DEFAULT true NOT NULL,
	"createdAt" timestamp DEFAULT now() NOT NULL,
	"updatedAt" timestamp
);
--> statement-breakpoint
CREATE TABLE "transportStopsTable" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "transportStopsTable_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"instituteId" integer NOT NULL,
	"routeId" integer NOT NULL,
	"stopName" varchar(120) NOT NULL,
	"pickupTime" varchar(10) NOT NULL,
	"dropTime" varchar(10) NOT NULL,
	"stopFee" numeric(10, 2),
	"sequenceOrder" integer DEFAULT 1 NOT NULL
);
--> statement-breakpoint
CREATE TABLE "transportVehiclesTable" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "transportVehiclesTable_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"instituteId" integer NOT NULL,
	"vehicleNumber" varchar(40) NOT NULL,
	"vehicleType" "vehicle_type" DEFAULT 'BUS' NOT NULL,
	"capacity" integer NOT NULL,
	"model" varchar(80),
	"driverName" varchar(120) NOT NULL,
	"driverPhone" varchar(20) NOT NULL,
	"driverLicenseNo" varchar(60),
	"attendantName" varchar(120),
	"attendantPhone" varchar(20),
	"insuranceExpiry" date,
	"fitnessExpiry" date,
	"status" "vehicle_status" DEFAULT 'ACTIVE' NOT NULL,
	"createdAt" timestamp DEFAULT now() NOT NULL,
	"updatedAt" timestamp
);
--> statement-breakpoint
CREATE TABLE "messageThreadsTable" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "messageThreadsTable_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"instituteId" integer NOT NULL,
	"subject" varchar(180) NOT NULL,
	"threadType" "message_thread_type" DEFAULT 'DIRECT' NOT NULL,
	"targetAudience" varchar(40),
	"createdBy" uuid NOT NULL,
	"recipientUserId" uuid,
	"lastMessageAt" timestamp DEFAULT now() NOT NULL,
	"lastMessagePreview" varchar(180),
	"createdAt" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "messagesTable" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "messagesTable_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"threadId" integer NOT NULL,
	"instituteId" integer NOT NULL,
	"senderId" uuid NOT NULL,
	"body" text NOT NULL,
	"isRead" boolean DEFAULT false NOT NULL,
	"readAt" timestamp,
	"createdAt" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "visitorLogsTable" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "visitorLogsTable_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"instituteId" integer NOT NULL,
	"visitorName" varchar(120) NOT NULL,
	"phone" varchar(20) NOT NULL,
	"idProofType" varchar(40),
	"idProofLast4" varchar(12),
	"purpose" "visitor_purpose" DEFAULT 'PARENT_MEETING' NOT NULL,
	"purposeDetail" varchar(240),
	"hostUserId" uuid,
	"hostName" varchar(120),
	"vehicleNo" varchar(30),
	"badgeNo" varchar(24),
	"checkInAt" timestamp DEFAULT now() NOT NULL,
	"checkOutAt" timestamp,
	"status" "visitor_status" DEFAULT 'CHECKED_IN' NOT NULL,
	"loggedBy" uuid,
	"remarks" text,
	"createdAt" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "libraryBooksTable" ADD CONSTRAINT "libraryBooksTable_instituteId_instituteProfileTable_id_fk" FOREIGN KEY ("instituteId") REFERENCES "public"."instituteProfileTable"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "libraryIssuesTable" ADD CONSTRAINT "libraryIssuesTable_instituteId_instituteProfileTable_id_fk" FOREIGN KEY ("instituteId") REFERENCES "public"."instituteProfileTable"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "libraryIssuesTable" ADD CONSTRAINT "libraryIssuesTable_bookId_libraryBooksTable_id_fk" FOREIGN KEY ("bookId") REFERENCES "public"."libraryBooksTable"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "libraryIssuesTable" ADD CONSTRAINT "libraryIssuesTable_studentId_studentsTable_id_fk" FOREIGN KEY ("studentId") REFERENCES "public"."studentsTable"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "libraryIssuesTable" ADD CONSTRAINT "libraryIssuesTable_staffId_staffTable_id_fk" FOREIGN KEY ("staffId") REFERENCES "public"."staffTable"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "libraryIssuesTable" ADD CONSTRAINT "libraryIssuesTable_issuedBy_users_id_fk" FOREIGN KEY ("issuedBy") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "libraryIssuesTable" ADD CONSTRAINT "libraryIssuesTable_returnedTo_users_id_fk" FOREIGN KEY ("returnedTo") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "librarySettingsTable" ADD CONSTRAINT "librarySettingsTable_instituteId_instituteProfileTable_id_fk" FOREIGN KEY ("instituteId") REFERENCES "public"."instituteProfileTable"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "studentTransportTable" ADD CONSTRAINT "studentTransportTable_instituteId_instituteProfileTable_id_fk" FOREIGN KEY ("instituteId") REFERENCES "public"."instituteProfileTable"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "studentTransportTable" ADD CONSTRAINT "studentTransportTable_academicYearId_academicYearsTable_id_fk" FOREIGN KEY ("academicYearId") REFERENCES "public"."academicYearsTable"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "studentTransportTable" ADD CONSTRAINT "studentTransportTable_studentId_studentsTable_id_fk" FOREIGN KEY ("studentId") REFERENCES "public"."studentsTable"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "studentTransportTable" ADD CONSTRAINT "studentTransportTable_routeId_transportRoutesTable_id_fk" FOREIGN KEY ("routeId") REFERENCES "public"."transportRoutesTable"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "studentTransportTable" ADD CONSTRAINT "studentTransportTable_stopId_transportStopsTable_id_fk" FOREIGN KEY ("stopId") REFERENCES "public"."transportStopsTable"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "transportRoutesTable" ADD CONSTRAINT "transportRoutesTable_instituteId_instituteProfileTable_id_fk" FOREIGN KEY ("instituteId") REFERENCES "public"."instituteProfileTable"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "transportRoutesTable" ADD CONSTRAINT "transportRoutesTable_vehicleId_transportVehiclesTable_id_fk" FOREIGN KEY ("vehicleId") REFERENCES "public"."transportVehiclesTable"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "transportStopsTable" ADD CONSTRAINT "transportStopsTable_instituteId_instituteProfileTable_id_fk" FOREIGN KEY ("instituteId") REFERENCES "public"."instituteProfileTable"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "transportStopsTable" ADD CONSTRAINT "transportStopsTable_routeId_transportRoutesTable_id_fk" FOREIGN KEY ("routeId") REFERENCES "public"."transportRoutesTable"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "transportVehiclesTable" ADD CONSTRAINT "transportVehiclesTable_instituteId_instituteProfileTable_id_fk" FOREIGN KEY ("instituteId") REFERENCES "public"."instituteProfileTable"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "messageThreadsTable" ADD CONSTRAINT "messageThreadsTable_instituteId_instituteProfileTable_id_fk" FOREIGN KEY ("instituteId") REFERENCES "public"."instituteProfileTable"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "messageThreadsTable" ADD CONSTRAINT "messageThreadsTable_createdBy_users_id_fk" FOREIGN KEY ("createdBy") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "messageThreadsTable" ADD CONSTRAINT "messageThreadsTable_recipientUserId_users_id_fk" FOREIGN KEY ("recipientUserId") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "messagesTable" ADD CONSTRAINT "messagesTable_threadId_messageThreadsTable_id_fk" FOREIGN KEY ("threadId") REFERENCES "public"."messageThreadsTable"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "messagesTable" ADD CONSTRAINT "messagesTable_instituteId_instituteProfileTable_id_fk" FOREIGN KEY ("instituteId") REFERENCES "public"."instituteProfileTable"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "messagesTable" ADD CONSTRAINT "messagesTable_senderId_users_id_fk" FOREIGN KEY ("senderId") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "visitorLogsTable" ADD CONSTRAINT "visitorLogsTable_instituteId_instituteProfileTable_id_fk" FOREIGN KEY ("instituteId") REFERENCES "public"."instituteProfileTable"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "visitorLogsTable" ADD CONSTRAINT "visitorLogsTable_hostUserId_users_id_fk" FOREIGN KEY ("hostUserId") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "visitorLogsTable" ADD CONSTRAINT "visitorLogsTable_loggedBy_users_id_fk" FOREIGN KEY ("loggedBy") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "uq_library_books_inst_isbn" ON "libraryBooksTable" USING btree ("instituteId","isbn");--> statement-breakpoint
CREATE INDEX "idx_library_books_inst_cat_active" ON "libraryBooksTable" USING btree ("instituteId","category","isActive");--> statement-breakpoint
CREATE INDEX "idx_library_issues_inst_status_due" ON "libraryIssuesTable" USING btree ("instituteId","status","dueDate");--> statement-breakpoint
CREATE INDEX "idx_library_issues_inst_book" ON "libraryIssuesTable" USING btree ("instituteId","bookId");--> statement-breakpoint
CREATE INDEX "idx_library_issues_inst_student" ON "libraryIssuesTable" USING btree ("instituteId","studentId");--> statement-breakpoint
CREATE UNIQUE INDEX "uq_student_transport_inst_year_student" ON "studentTransportTable" USING btree ("instituteId","academicYearId","studentId");--> statement-breakpoint
CREATE INDEX "idx_student_transport_inst_route" ON "studentTransportTable" USING btree ("instituteId","routeId","isActive");--> statement-breakpoint
CREATE UNIQUE INDEX "uq_transport_routes_inst_code" ON "transportRoutesTable" USING btree ("instituteId","routeCode");--> statement-breakpoint
CREATE INDEX "idx_transport_routes_inst_vehicle" ON "transportRoutesTable" USING btree ("instituteId","vehicleId");--> statement-breakpoint
CREATE INDEX "idx_transport_stops_route_seq" ON "transportStopsTable" USING btree ("routeId","sequenceOrder");--> statement-breakpoint
CREATE UNIQUE INDEX "uq_transport_vehicles_inst_num" ON "transportVehiclesTable" USING btree ("instituteId","vehicleNumber");--> statement-breakpoint
CREATE INDEX "idx_transport_vehicles_inst_status" ON "transportVehiclesTable" USING btree ("instituteId","status");--> statement-breakpoint
CREATE INDEX "idx_msg_threads_inst_recipient" ON "messageThreadsTable" USING btree ("instituteId","recipientUserId","lastMessageAt");--> statement-breakpoint
CREATE INDEX "idx_msg_threads_inst_creator" ON "messageThreadsTable" USING btree ("instituteId","createdBy","lastMessageAt");--> statement-breakpoint
CREATE INDEX "idx_messages_thread_created" ON "messagesTable" USING btree ("threadId","createdAt");--> statement-breakpoint
CREATE INDEX "idx_visitor_logs_inst_status_in" ON "visitorLogsTable" USING btree ("instituteId","status","checkInAt");