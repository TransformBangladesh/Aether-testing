import React, { useState, useCallback, useEffect } from 'react';
import { Session } from '@supabase/supabase-js';
import { supabase } from './services/supabaseClient';
import { getCourses, createCourse, updateCourse, deleteCourse, getCourseById } from './services/courseService';
import { generateCourseOutline, generateLessonContent, generateCourseRecommendations } from './services/geminiService';
import { CourseOutline, Course, CourseLength, SurveyAnswers, Lesson, Recommendation, CourseSummary } from './types';
import CourseCreationScreen from './components/CourseCreationScreen';
import CourseView from './components/CourseView';
import LoadingOverlay from './components/LoadingOverlay';
import AuthScreen from './components/AuthScreen';
import Dashboard from './components/Dashboard';
import Sidebar from './components/Sidebar';
import MyCourses from './components/MyCourses';
import Settings from './components/Settings';

type View = 'auth' | 'dashboard' | 'my-courses' | 'creation' | 'learning' | 'settings';

// Helper for ensuring new fields exist for backward compatibility
const mapToCompleteCourse = (course: Course): Course => {
    return {
        ...course,
        course_outline: (course.course_outline || []).map(module => ({
            ...module,
            lessons: module.lessons.map((lesson: Lesson) => ({
                ...lesson,
                notes: lesson.notes || '',
                content: lesson.content || '',
                quiz: lesson.quiz || null,
                quizError: lesson.quizError || null,
                visualAid: lesson.visualAid || null,
                visualAidError: lesson.visualAidError || null,
                flashcards: lesson.flashcards || null,
                flashcardsError: lesson.flashcardsError || null,
            })),
        }))
    };
};

const App: React.FC = () => {
    const [session, setSession] = useState<Session | null>(null);
    const [view, setView] = useState<View>('dashboard');
    const [isLoading, setIsLoading] = useState(true);
    const [loadingMessage, setLoadingMessage] = useState('Initializing...');

    const [isGeneratingContent, setIsGeneratingContent] = useState(false);
    const [generationProgress, setGenerationProgress] = useState({ current: 0, total: 0 });

    const [courses, setCourses] = useState<CourseSummary[]>([]);
    const [selectedCourse, setSelectedCourse] = useState<Course | null>(null);
    const [isSidebarCollapsed, setIsSidebarCollapsed] = useState(false);
    
    const [recommendations, setRecommendations] = useState<Recommendation[] | null>(null);
    const [initialCreationTopic, setInitialCreationTopic] = useState<string | undefined>(undefined);

    // Theming state
    const [theme, setTheme] = useState(() => localStorage.getItem('app-theme') || 'dark-blue');
    const [accentColor, setAccentColor] = useState(() => localStorage.getItem('app-accent') || '#3B82F6');

    // Theming effect
    useEffect(() => {
        localStorage.setItem('app-theme', theme);
        const html = document.documentElement;
        html.classList.remove('theme-dark-blue', 'theme-light-solaris', 'theme-crimson-night');
        html.classList.add(`theme-${theme}`);
    }, [theme]);

    useEffect(() => {
        localStorage.setItem('app-accent', accentColor);
        document.documentElement.style.setProperty('--color-primary', accentColor);
    }, [accentColor]);


    // Auth effect
    useEffect(() => {
        supabase.auth.getSession().then(({ data: { session } }) => {
            setSession(session);
            setView(session ? 'dashboard' : 'auth');
            setIsLoading(false);
        });

        const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, session) => {
            setSession(session);
            setView(session ? 'dashboard' : 'auth');
            if (!session) {
                setCourses([]);
                setSelectedCourse(null);
            }
        });

        return () => subscription.unsubscribe();
    }, []);

    // Data fetching effect
    useEffect(() => {
        if ((view === 'dashboard' || view === 'my-courses') && session) {
            const fetchUserCoursesAndRecommendations = async () => {
                if (courses.length === 0) {
                    setIsLoading(true);
                    setLoadingMessage('Loading your courses...');
                }
                try {
                    const userCourses = await getCourses(); // Fetches summaries
                    setCourses(userCourses);

                    if (view === 'dashboard' && !recommendations) {
                        const existingTopics = userCourses.map(c => c.course_topic);
                        generateCourseRecommendations(existingTopics).then(setRecommendations);
                    }

                } catch (error) {
                    console.error("Failed to fetch courses:", error);
                    alert("Could not load your courses. Please try again.");
                } finally {
                    setIsLoading(false);
                }
            };
            fetchUserCoursesAndRecommendations();
        }
    }, [view, session]);


    const handleCreateCourse = async (topic: string, answers: SurveyAnswers, length: CourseLength) => {
        if (!session) return;
        setIsLoading(true);
        setLoadingMessage('Generating your personalized course outline...');
        setInitialCreationTopic(undefined); // Clear topic after use
        try {
            const initialOutline = await generateCourseOutline(topic, answers, length);

            if (!initialOutline || initialOutline.length === 0 || initialOutline[0].lessons.length === 0) {
                throw new Error("Failed to generate a valid course outline. Please try a different topic.");
            }

            const outlineWithPlaceholders: CourseOutline = initialOutline.map(module => ({
                ...module,
                lessons: module.lessons.map(lesson => ({
                    ...lesson,
                    notes: '',
                    content: '',
                    quiz: null, quizError: null,
                    visualAid: null, visualAidError: null,
                    flashcards: null, flashcardsError: null,
                })),
            }));

            const newCourseData = {
                course_topic: topic,
                survey_answers: answers,
                course_outline: outlineWithPlaceholders,
                current_lesson: null,
            };

            const createdCourse = await createCourse(newCourseData);
            let courseInProgress = JSON.parse(JSON.stringify(createdCourse));

            setLoadingMessage('Preparing your first lesson...');

            const firstModuleTitle = courseInProgress.course_outline[0].moduleTitle;
            const firstLessonTitle = courseInProgress.course_outline[0].lessons[0].title;

            const firstLessonContent = await generateLessonContent(
                topic,
                answers,
                firstModuleTitle,
                firstLessonTitle
            );

            courseInProgress.course_outline[0].lessons[0].content = firstLessonContent;
            courseInProgress.course_outline[0].lessons[0].completed = true;
            courseInProgress.current_lesson = { moduleIndex: 0, lessonIndex: 0 };

            await updateCourse(courseInProgress.id, {
                course_outline: courseInProgress.course_outline,
                current_lesson: courseInProgress.current_lesson
            });

            // Add summary to the list, select the full course for viewing
            const courseSummary: CourseSummary = {
                id: courseInProgress.id,
                updated_at: courseInProgress.updated_at,
                course_topic: courseInProgress.course_topic,
            };
            setCourses(prev => [courseSummary, ...prev]);
            setSelectedCourse(courseInProgress);
            
            setView('learning');
            setIsLoading(false);

            generateRemainingLessonsInBackground(courseInProgress);

        } catch (error) {
            alert(error instanceof Error ? error.message : 'An unknown error occurred.');
            setView('dashboard');
            setIsLoading(false);
        }
    };

    const generateRemainingLessonsInBackground = async (course: Course) => {
        if (!course.course_outline) return;

        setIsGeneratingContent(true);
        const totalLessons = course.course_outline.reduce((acc, module) => acc + module.lessons.length, 0);
        if (totalLessons > 0) {
            setGenerationProgress({ current: 1, total: totalLessons });
        }

        let lessonsGenerated = 1;
        let previousLessonContent: string | undefined = course.course_outline[0]?.lessons[0]?.content;
        let workingOutline = JSON.parse(JSON.stringify(course.course_outline));

        for (let mIndex = 0; mIndex < workingOutline.length; mIndex++) {
            for (let lIndex = 0; lIndex < workingOutline[mIndex].lessons.length; lIndex++) {
                if (mIndex === 0 && lIndex === 0) {
                    continue;
                }

                const moduleTitle = workingOutline[mIndex].moduleTitle;
                const lessonTitle = workingOutline[mIndex].lessons[lIndex].title;

                let newContent: string;
                try {
                    newContent = await generateLessonContent(course.course_topic, course.survey_answers, moduleTitle, lessonTitle, previousLessonContent);
                    previousLessonContent = newContent;
                } catch (e) {
                    console.error(`Failed to generate content for lesson: ${lessonTitle}`, e);
                    newContent = `*Error: Failed to generate content for this lesson. Please try again.*`;
                    previousLessonContent = newContent;
                }

                lessonsGenerated++;
                workingOutline[mIndex].lessons[lIndex].content = newContent;

                const updatedOutlineForState = JSON.parse(JSON.stringify(workingOutline));

                setSelectedCourse(current => {
                    if (current && current.id === course.id) {
                        return { ...current, course_outline: updatedOutlineForState };
                    }
                    return current;
                });

                setGenerationProgress({ current: lessonsGenerated, total: totalLessons });

                await updateCourse(course.id, { course_outline: updatedOutlineForState });

                await new Promise(resolve => setTimeout(resolve, 1000));
            }
        }

        setIsGeneratingContent(false);
    };

    const handleUpdateCourse = useCallback(async (courseId: string, updates: Partial<Course>) => {
        try {
            await updateCourse(courseId, updates);
            // Update the selected course if it's the one being changed
            if (selectedCourse?.id === courseId) {
                setSelectedCourse(prev => prev ? { ...prev, ...updates } : null);
            }
        } catch (error) {
            console.error("Failed to update course:", error);
            // Optionally notify user
        }
    }, [selectedCourse]);
    
    const handleDeleteCourse = async (courseId: string) => {
        if (window.confirm("Are you sure you want to delete this course? This action cannot be undone.")) {
            try {
                await deleteCourse(courseId);
                setCourses(prev => prev.filter(c => c.id !== courseId));
            } catch (error) {
                console.error("Failed to delete course:", error);
                alert("Could not delete the course. Please try again.");
            }
        }
    };
    
    const handleSelectCourse = async (courseId: string) => {
        setIsLoading(true);
        setLoadingMessage('Loading your course...');
        try {
            const fullCourse = await getCourseById(courseId);
            const courseWithDefaults = mapToCompleteCourse(fullCourse);
            setSelectedCourse(courseWithDefaults);
            setView('learning');
        } catch (error) {
            console.error("Failed to fetch full course details:", error);
            alert("Could not load the selected course.");
        } finally {
            setIsLoading(false);
        }
    };

    const handleLogout = async () => {
        setIsLoading(true);
        setLoadingMessage('Logging out...');
        await supabase.auth.signOut();
        setIsLoading(false);
    };

    const handleNavigation = (destination: 'dashboard' | 'my-courses' | 'creation' | 'settings') => {
        setSelectedCourse(null);
        setInitialCreationTopic(undefined);
        setView(destination);
    }
    
    const handleStartRecommendedCourse = (topic: string) => {
        setInitialCreationTopic(topic);
        setView('creation');
    };

    const renderContent = () => {
        switch (view) {
            case 'dashboard':
                return <Dashboard
                    userName={session?.user?.user_metadata?.name || session?.user?.email || 'Learner'}
                    courses={courses}
                    recommendations={recommendations}
                    onSelectCourse={handleSelectCourse}
                    onNavigate={handleNavigation}
                    onStartRecommendedCourse={handleStartRecommendedCourse}
                    onLogout={handleLogout}
                    onDeleteCourse={handleDeleteCourse}
                />;
            case 'my-courses':
                 return <MyCourses
                    courses={courses}
                    onSelectCourse={handleSelectCourse}
                    onNewCourse={() => setView('creation')}
                    onDeleteCourse={handleDeleteCourse}
                />;
            case 'creation':
                return <CourseCreationScreen onCreateCourse={handleCreateCourse} initialTopic={initialCreationTopic} />;
            case 'learning':
                if (selectedCourse) {
                    return <CourseView
                        key={selectedCourse.id}
                        initialCourse={selectedCourse}
                        onCourseUpdate={handleUpdateCourse}
                        isGeneratingContent={isGeneratingContent}
                        generationProgress={generationProgress}
                    />;
                }
                // Fallback if no course is selected
                setView('dashboard');
                return null;
            case 'settings':
                return <Settings
                    currentTheme={theme}
                    onSetTheme={setTheme}
                    currentAccent={accentColor}
                    onSetAccent={setAccentColor}
                />;
            default:
                setView('dashboard');
                return null;
        }
    };
    
    if (isLoading && !session) return <LoadingOverlay message={loadingMessage} />;
    if (!session) return <AuthScreen />;

    return (
        <div className="flex h-screen bg-background text-text-main font-sans">
            <Sidebar 
                activeView={view} 
                onNavigate={handleNavigation}
                isCollapsed={isSidebarCollapsed}
                onToggle={() => setIsSidebarCollapsed(prev => !prev)}
            />
            <main className="flex-1 overflow-y-auto">
                {isLoading && <LoadingOverlay message={loadingMessage} />}
                {!isLoading && renderContent()}
            </main>
        </div>
    );
};

export default App;
