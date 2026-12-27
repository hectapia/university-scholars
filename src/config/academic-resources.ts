import type { Document } from 'mongodb';

export interface AcademicField {
    name: string;
    label: string;
    rule: string;
    type?: string;
    numeric?: boolean;
    dateOnly?: boolean;
    objectId?: boolean;
    reference?: {
        collection: string;
        field?: string;
    };
}

const field = (
    name: string,
    label: string,
    rule: string,
    options: Pick<AcademicField, 'type' | 'numeric' | 'dateOnly' | 'objectId' | 'reference'> = {}
): AcademicField => ({ name, label, rule, ...options });

export const academicResources = {
    students: {
        collection: 'students',
        label: 'Students',
        fields: [
            field('fname', 'First name', 'required|string'),
            field('lname', 'Last name', 'required|string'),
            field('email', 'Email address', 'required|email'),
            field('major', 'Major', 'required|string'),
            field('programCode', 'Program code', 'string', {
                reference: { collection: 'programs', field: 'programCode' }
            }),
            field('gender', 'Gender', 'required|string'),
            field('city', 'City', 'required|string'),
            field('state', 'State / province', 'required|string'),
            field('birthdate', 'Birth date', 'string', { type: 'date', dateOnly: true })
        ]
    },
    departments: {
        collection: 'departments',
        label: 'Departments',
        fields: [
            field('department', 'Department name', 'required|string'),
            field('deptCode', 'Department code', 'required|string')
        ]
    },
    courses: {
        collection: 'courses',
        label: 'Courses',
        fields: [
            field('deptCode', 'Department code', 'required|string', {
                reference: { collection: 'departments', field: 'deptCode' }
            }),
            field('courseNum', 'Course number', 'required|string'),
            field('courseName', 'Course name', 'required|string')
        ]
    },
    programs: {
        collection: 'programs',
        label: 'Programs',
        fields: [
            field('programName', 'Program name', 'required|string'),
            field('programCode', 'Program code', 'required|string'),
            field('deptCode', 'Department code', 'required|string', {
                reference: { collection: 'departments', field: 'deptCode' }
            })
        ]
    },
    instructors: {
        collection: 'instructors',
        label: 'Instructors',
        fields: [
            field('fname', 'First name', 'required|string'),
            field('lname', 'Last name', 'required|string'),
            field('email', 'Email address', 'required|email'),
            field('deptCode', 'Department code', 'required|string', {
                reference: { collection: 'departments', field: 'deptCode' }
            })
        ]
    },
    terms: {
        collection: 'terms',
        label: 'Terms',
        fields: [
            field('termName', 'Term name', 'required|string'),
            field('startDate', 'Start date', 'required|string', { type: 'date', dateOnly: true }),
            field('endDate', 'End date', 'required|string', { type: 'date', dateOnly: true })
        ]
    },
    'course-sections': {
        collection: 'course-sections',
        label: 'Course sections',
        fields: [
            field('courseId', 'Course ID', 'required|string', {
                objectId: true,
                reference: { collection: 'courses' }
            }),
            field('instructorId', 'Instructor ID', 'required|string', {
                objectId: true,
                reference: { collection: 'instructors' }
            }),
            field('termId', 'Term ID', 'required|string', {
                objectId: true,
                reference: { collection: 'terms' }
            }),
            field('sectionNumber', 'Section number', 'required|string'),
            field('capacity', 'Capacity', 'required|integer|min:1', {
                type: 'number',
                numeric: true
            })
        ]
    },
    enrollments: {
        collection: 'enrollments',
        label: 'Enrollments',
        fields: [
            field('studentId', 'Student ID', 'required|string', {
                objectId: true,
                reference: { collection: 'students' }
            }),
            field('sectionId', 'Section ID', 'required|string', {
                objectId: true,
                reference: { collection: 'course-sections' }
            }),
            field('status', 'Enrollment status', 'required|in:enrolled,waitlisted,withdrawn'),
            field('enrolledAt', 'Enrolled date', 'required|string', { type: 'date', dateOnly: true })
        ]
    }
} satisfies Record<string, {
    collection: string;
    label: string;
    fields: AcademicField[];
}>;

export type AcademicResource = keyof typeof academicResources;

export interface AcademicRecord extends Document {
    [key: string]: unknown;
}
