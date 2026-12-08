
import { Activity, LogOut } from "lucide-react";
import { useAuth } from "../context/AuthContext";

const Dashboard = () => {
    const { user, logout } = useAuth();

    const handleLogout = async () => {
        await logout();
    };

    return (
        <main className="dashboard-placeholder">
            <div className="auth-brand">
                <div className="brand-icon">
                    <Activity size={25} />
                </div>
                <span>AlertMesh</span>
            </div>

            <div className="welcome-card">
                <Activity size={42} />
                <h1>Welcome to AlertMesh, {user?.name}</h1>
                <p>
                    Authentication is working. Your monitoring dashboard
                    will be built in the next milestone.
                </p>

                <button
                    className="primary-button"
                    onClick={handleLogout}
                >
                    <LogOut size={18} />
                    Sign out
                </button>
            </div>
        </main>
    );
};

export default Dashboard;
