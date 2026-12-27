export type Resource =
  | 'students'
  | 'departments'
  | 'courses'
  | 'programs'
  | 'instructors'
  | 'terms'
  | 'course-sections'
  | 'enrollments';

export interface AcademicRecord {
  _id?: string;
  fname?: string;
  lname?: string;
  email?: string;
  major?: string;
  gender?: string;
  city?: string;
  state?: string;
  birthdate?: string;
  department?: string;
  deptCode?: string;
  courseNum?: string;
  courseName?: string;
  programName?: string;
  programCode?: string;
  instructorId?: string;
  termId?: string;
  termName?: string;
  startDate?: string;
  endDate?: string;
  courseId?: string;
  sectionNumber?: string;
  capacity?: number;
  studentId?: string;
  sectionId?: string;
  status?: string;
  enrolledAt?: string;
}

export interface AuthStatus {
  authenticated: boolean;
  user: { displayName?: string; role?: 'editor' | 'admin' } | null;
  githubOAuthConfigured: boolean;
}

export type RecordPayload = Record<string, string>;
