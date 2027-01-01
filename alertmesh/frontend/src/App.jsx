
import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";

import { AuthProvider, useAuth } from "./context/AuthContext";
import ProtectedRoute from "./components/layout/ProtectedRoute";
import Monitors from "./pages/Monitors";
import MonitorDetails from "./pages/MonitorDetails";
import Incidents from "./pages/Incidents";
import IncidentDetails from "./pages/IncidentDetails";
import Login from "./pages/Login";
import Register from "./pages/Register";
import Dashboard from "./pages/Dashboard";
import Projects from "./pages/Projects";
import ProjectDetails from "./pages/ProjectDetails";
import Settings from "./pages/Settings";
import "./App.css";

const PublicRoute = ({ children }) => {
    const { isAuthenticated, loading, reconnecting } = useAuth();

    // Signing in stays possible while the old session cannot be restored.
    if (loading && !reconnecting) {
        return <div className="loading-screen">Loading AlertMesh...</div>;
    }

    return isAuthenticated
        ? <Navigate to="/" replace />
        : children;
};

const AppRoutes = () => (
    <Routes>
        <Route
            path="/login"
            element={
                <PublicRoute>
                    <Login />
                </PublicRoute>
            }
        />

        <Route
            path="/register"
            element={
                <PublicRoute>
                    <Register />
                </PublicRoute>
            }
        />

        <Route element={<ProtectedRoute />}>
            <Route path="/" element={<Dashboard />} />
            <Route path="/projects" element={<Projects />} />
            <Route path="/projects/:projectId" element={<ProjectDetails />} />
            <Route path="/monitors" element={<Monitors />} />
            <Route path="/monitors/:monitorId" element={<MonitorDetails />} />
            <Route path="/incidents" element={<Incidents />} />
            <Route path="/incidents/:incidentId" element={<IncidentDetails />} />
            <Route path="/settings" element={<Settings />} />
        </Route>

        <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
);

function App() {
    return (
        <BrowserRouter>
            <AuthProvider>
                <AppRoutes />
            </AuthProvider>
        </BrowserRouter>
    );
}

export default App;
