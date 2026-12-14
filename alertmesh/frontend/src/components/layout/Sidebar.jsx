
import { NavLink } from "react-router-dom";
import {
    LayoutDashboard,
    Activity,
    AlertTriangle,
    Settings,
    ShieldCheck,
    FolderKanban
} from "lucide-react";

const Sidebar = () => {
    const navItems = [
        {
            label: "Overview",
            path: "/",
            icon: LayoutDashboard,
            end: true
        },
        {
            label: "Monitors",
            path: "/monitors",
            icon: Activity
        },
        {
            label: "Incidents",
            path: "/incidents",
            icon: AlertTriangle
        },
        {
            label: "Projects",
            path: "/projects",
            icon: FolderKanban
        },
    ];

    return (
        <aside className="app-sidebar">
            <div className="sidebar-brand">
                <div className="sidebar-brand-icon">
                    <Activity size={22} />
                </div>
                <span>AlertMesh</span>
            </div>

            <div className="sidebar-section-label">
                WORKSPACE
            </div>

            <nav className="sidebar-nav">
                {navItems.map(({ label, path, icon: Icon, end }) => (
                    <NavLink
                        key={path}
                        to={path}
                        end={end}
                        className={({ isActive }) =>
                            `sidebar-link ${isActive ? "active" : ""}`
                        }
                    >
                        <Icon size={19} />
                        <span>{label}</span>
                    </NavLink>
                ))}
            </nav>

            <div className="sidebar-bottom">
                <div className="sidebar-link disabled">
                    <Settings size={19} />
                    <span>Settings</span>
                    <span className="coming-soon">Soon</span>
                </div>

                <div className="sidebar-status">
                    <ShieldCheck size={17} />
                    <div>
                        <strong>System monitoring</strong>
                        <span>AlertMesh workspace</span>
                    </div>
                </div>
            </div>
        </aside>
    );
};

export default Sidebar;
