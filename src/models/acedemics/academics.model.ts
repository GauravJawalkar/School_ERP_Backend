import { boolean, date, index, integer, pgEnum, pgTable, timestamp, uuid, varchar, text } from "drizzle-orm/pg-core";
import { instituteProfileTable } from "../institute/instituteProfile.model";
import { staffTable } from "../staff/staff.model";
import { usersTable } from "../user/users.model";
import { enrollmentStatusEnum, studentsTable } from "../students/students.model";

export const classSectionEnums = pgEnum('classSectionName', ['A', 'B', 'C', 'D', 'E', 'F'])
export const subjectTypeEnum = pgEnum('subjectType', ['THEORY', 'PRACTICAL', 'LAB'])
export const daysOfWeekEnum = pgEnum('daysOfWeek', ['1', '2', '3', '4', '5', '6', '7'])
export const timetableSlotTypeEnum = pgEnum('timetable_slot_type', ['CLASS', 'SHORT_BREAK', 'LONG_BREAK'])
export const applicationStatusEnum = pgEnum('applicationStatus', ['PENDING', 'APPROVED', 'REJECTED', 'INQUIRY']);

export const academicYearsTable = pgTable('academicYearsTable', {
    id: integer('id').generatedAlwaysAsIdentity().primaryKey(),
    instituteId: integer('instituteId').notNull().references(() => instituteProfileTable.id),
    name: varchar('name').notNull(),
    startDate: date('startDate').notNull(),
    endDate: date('endDate').notNull(),
    isActive: boolean('isActiveYear').notNull(),
})

export const admissionsTable = pgTable('admissionsTable', {
    id: integer('id').generatedAlwaysAsIdentity().primaryKey(),
    academicYearId: integer('academicYearId').references(() => academicYearsTable.id, { onDelete: 'cascade' }).notNull(),
    admissionDate: date('admissionDate').notNull(),
    instituteId: integer('instituteId').references(() => instituteProfileTable.id, { onDelete: 'cascade' }).notNull(),
    userId: uuid('userId').references(() => usersTable.id, { onDelete: 'cascade' }),
    name: varchar('name', { length: 100 }).notNull(),
    board: varchar('board', { length: 100 }).notNull(),
    parentPhoneNo: varchar('parentPhoneNo', { length: 15 }).notNull(),
    applicationStatus: applicationStatusEnum('status').notNull().default('PENDING'),
    classId: integer('classId').references(() => classesTable.id, { onDelete: 'cascade' }).notNull(),
    isDeleted: boolean('isDeleted').default(false),
    deletedAt: timestamp('deletedAt'),
    deletedBy: uuid('deletedBy').references(() => usersTable.id, { onDelete: 'set null' }),
    deletionReason: text('deletionReason'),
    createdAt: timestamp('createdAt').defaultNow().notNull(),
    updatedAt: timestamp('updatedAt').$onUpdate(() => new Date()),
})

export const EDUCATIONAL_BOARDS = ['CBSE', 'ICSE', 'STATE_BOARD', 'IB', 'CAMBRIDGE', 'NIOS', 'OTHER'] as const;
export type EducationalBoard = (typeof EDUCATIONAL_BOARDS)[number] | string;

export const classesTable = pgTable('classesTable', {
    id: integer('id').generatedAlwaysAsIdentity().primaryKey(),
    instituteId: integer('instituteId').references(() => instituteProfileTable.id).notNull(),
    className: varchar('className', { length: 50 }).notNull(),
    board: varchar('board', { length: 50 }).notNull().default('CBSE'),
    orderIndex: integer('orderIndex'),
    academicYearId: integer('academicYearId').references(() => academicYearsTable.id, { onDelete: 'cascade' }).notNull(),
    capacity: integer('capacity'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
})

export const sectionsTable = pgTable('sectionsTable', {
    id: integer('id').generatedAlwaysAsIdentity().primaryKey(),
    name: classSectionEnums('name').notNull(),
    classId: integer('classId').references(() => classesTable.id, { onDelete: 'cascade' }),
    classTeacherId: integer('classTeacherId').references(() => staffTable.id, { onDelete: 'set null' }),
    roomNumber: varchar('roomNumber', { length: 20 }),
    capacity: integer('capacity'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull()
})

export const subjectsTable = pgTable('subjectsTable', {
    id: integer('id').primaryKey().generatedAlwaysAsIdentity(),
    instituteId: integer("instituteId").references(() => instituteProfileTable.id),
    name: varchar('name', { length: 50 }).notNull(),
    code: varchar('code', { length: 20 }),
    type: subjectTypeEnum('type').notNull(),
    description: varchar('description', { length: 255 }),
    isActive: boolean('isActive').default(true),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
})

export const classSubjectsTable = pgTable('classSubjectsTable', {
    id: integer('id').generatedAlwaysAsIdentity().primaryKey(),
    classId: integer('classId').references(() => classesTable.id, { onDelete: 'cascade' }).notNull(),
    subjectId: integer('subjectId').references(() => subjectsTable.id, { onDelete: 'cascade' }).notNull(),
    academicYearId: integer('academicYearId').references(() => academicYearsTable.id, { onDelete: 'cascade' }).notNull(),
    displayName: varchar('displayName', { length: 100 }),
    maxMarks: integer('maxMarks'),
    minPassingMarks: integer('minPassingMarks'),
    isCompulsory: boolean('isCompulsory').default(true),
    isActive: boolean('isActive').default(true),
    createdAt: timestamp('createdAt').defaultNow().notNull(),
    updatedAt: timestamp('updatedAt').$onUpdate(() => new Date()),
})

export const subjectAllocationsTable = pgTable('subjectAllocationsTable', {
    id: integer('id').generatedAlwaysAsIdentity().primaryKey(),
    academicYearId: integer('academicYearId').references(() => academicYearsTable.id, { onDelete: 'cascade' }).notNull(),
    instituteId: integer('instituteId').references(() => instituteProfileTable.id, { onDelete: 'cascade' }).notNull(),
    classId: integer('classId').references(() => classesTable.id, { onDelete: 'cascade' }).notNull(),
    sectionId: integer('sectionId').references(() => sectionsTable.id, { onDelete: 'cascade' }).notNull(),
    classSubjectId: integer('subjectId').references(() => classSubjectsTable.id, { onDelete: 'cascade' }).notNull(),
    teacherId: integer('teacherId').references(() => staffTable.id, { onDelete: 'cascade' })
})

export const timeTableSlotsTable = pgTable(
    'timeTableSlotsTable',
    {
        id: integer('id').generatedAlwaysAsIdentity().primaryKey(),
        instituteId: integer('instituteId').references(() => instituteProfileTable.id, { onDelete: 'cascade' }),
        academicYearId: integer('academicYearId').references(() => academicYearsTable.id, { onDelete: 'cascade' }),
        classId: integer('classId').references(() => classesTable.id, { onDelete: 'cascade' }).notNull(),
        sectionId: integer('sectionId').references(() => sectionsTable.id, { onDelete: 'cascade' }).notNull(),
        dayOfWeek: daysOfWeekEnum('dayOfWeek').notNull(),
        startTime: varchar('startTime', { length: 10 }).notNull(),
        endTime: varchar('endTime', { length: 10 }).notNull(),
        subjectAllocationId: integer('subjectAllocationId').references(() => subjectAllocationsTable.id, { onDelete: 'cascade' }),
        slotType: timetableSlotTypeEnum('slotType').default('CLASS').notNull(),
        label: varchar('label', { length: 80 }),
        roomNumber: varchar('roomNumber', { length: 30 }),
        createdAt: timestamp('createdAt').defaultNow().notNull(),
        updatedAt: timestamp('updatedAt').$onUpdate(() => new Date())
    },
    (t) => [
        index('idx_timetable_section_day').on(t.sectionId, t.dayOfWeek),
        index('idx_timetable_inst_day').on(t.instituteId, t.dayOfWeek)
    ]
);