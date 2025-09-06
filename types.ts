export type SurveyAnswers = { [key: string]: string };

export type CourseLength = 'small' | 'medium' | 'large';

export interface Flashcard {
  term: string;
  definition: string;
}

export interface Lesson {
  title: string;
  completed: boolean;
  notes?: string;
  content?: string;
  quiz?: Quiz | null;
  quizError?: string | null;
  visualAid?: {
    prompt: string;
    imageB64?: string; // Optional for backward compatibility
    imageUrl?: string; // New field for storing URL
  } | null;
  visualAidError?: string | null;
  flashcards?: Flashcard[] | null;
  flashcardsError?: string | null;
}

export interface Module {
  moduleTitle: string;
  lessons: Lesson[];
}

export type CourseOutline = Module[];

export interface CurrentLesson {
  moduleIndex: number;
  lessonIndex: number;
}

export interface QuizQuestion {
  question: string;
  options: string[];
  correctAnswer: number; // index of the correct option
}

export type Quiz = QuizQuestion[];

// Represents a summary of a course for list views, to keep initial loads light.
export interface CourseSummary {
    id: string;
    updated_at: string;
    course_topic: string;
}

// Represents a full course object as stored in the database
export interface Course {
    id: string;
    user_id: string;
    created_at: string;
    updated_at: string;
    course_topic: string;
    survey_answers: SurveyAnswers;
    course_outline?: CourseOutline; // Made optional for summary views
    current_lesson: CurrentLesson | null;
}

export interface Recommendation {
  title: string;
  description: string;
}
