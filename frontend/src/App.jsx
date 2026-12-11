import { Navigate, Route, Routes } from "react-router-dom";
import { lazy, Suspense } from "react";

import Login from "./pages/Login";
import ProtectedRoute from "./components/auth/ProtectedRoute.jsx";

const InstructorDashboard = lazy(() => import("./pages/InstructorDashboard.jsx"));
const TeamDashboard = lazy(() => import("./pages/TeamDashboard.jsx"));
const TeamIndex = lazy(() => import("./pages/TeamIndex.jsx"));
const CourseDashboard = lazy(() => import("./pages/CourseDashboard.jsx"));
const Roster = lazy(() => import("./pages/Roster.jsx"));
const StudentDashboard = lazy(() => import("./pages/StudentDashboard.jsx"));

function App() {
    return (
        <Suspense fallback={<main className="auth-status" role="status">Loading page…</main>}>
            <Routes>
                <Route path="/login" element={<Login />} />

                <Route
                    path="/"
                    element={(
                        <ProtectedRoute instructorOnly>
                            <InstructorDashboard />
                        </ProtectedRoute>
                    )}
                />

                <Route
                    path="/course/:courseId"
                    element={(
                        <ProtectedRoute instructorOnly>
                            <CourseDashboard />
                        </ProtectedRoute>
                    )}
                />

                <Route
                    path="/team"
                    element={(
                        <ProtectedRoute instructorOnly>
                            <TeamIndex />
                        </ProtectedRoute>
                    )}
                />

                <Route
                    path="/team/:teamId"
                    element={(
                        <ProtectedRoute>
                            <TeamDashboard />
                        </ProtectedRoute>
                    )}
                />

                <Route
                    path="/course/:courseId/roster"
                    element={(
                        <ProtectedRoute instructorOnly>
                            <Roster />
                        </ProtectedRoute>
                    )}
                />

                <Route
                    path="/student/:userId"
                    element={(
                        <ProtectedRoute>
                            <StudentDashboard />
                        </ProtectedRoute>
                    )}
                />

                <Route path="*" element={<Navigate to="/" replace />} />
            </Routes>
        </Suspense>
    );
}

export default App;
