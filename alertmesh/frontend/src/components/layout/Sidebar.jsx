
import { NavLink } from "react-router-dom";
import {
    Activity,
    AlertTriangle,
    ChartNoAxesCombined,
    Clock3,
    FolderKanban,
    LayoutDashboard,
    Settings,
    ShieldCheck
} from "lucide-react";

import "./Sidebar.css";

const workspaceItems = [
    {
        label: "Overview",
        path: "/",
        icon: LayoutDashboard,
        end: true
    },
    {
        label: "Projects",
        path: "/projects",
        icon: FolderKanban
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
    }
];

const upcomingItems = [
    {
        label: "Analytics",
        icon: ChartNoAxesCombined
    },
    {
        label: "Check History",
        icon: Clock3
    }
];

const SidebarLink = ({ item }) => {
    const Icon = item.icon;

    return (
        <NavLink
            to={item.path}
            end={item.end}
            className={({ isActive }) =>
                `sidebar-link ${isActive ? "active" : ""}`
            }
        >
            <Icon size={18} strokeWidth={1.8} />
            <span>{item.label}</span>
        </NavLink>
    );
};

const Sidebar = () => {
    return (
        <aside className="app-sidebar">
            <div className="sidebar-brand">
                <div className="sidebar-brand-icon">
                    <Activity size={22} strokeWidth={2.2} />
                </div>

                <div className="sidebar-brand-text">
                    <span>AlertMesh</span>
                    <small>API OBSERVABILITY</small>
                </div>
            </div>

            <div className="sidebar-workspace">
                <div className="workspace-avatar">AM</div>

                <div className="workspace-details">
                    <strong>My Workspace</strong>
                    <span>Personal workspace</span>
                </div>

                <span className="workspace-indicator" />
            </div>

            <div className="sidebar-scroll-area">
                <div className="sidebar-group">
                    <div className="sidebar-section-label">
                        WORKSPACE
                    </div>

                    <nav className="sidebar-nav">
                        {workspaceItems.map((item) => (
                            <SidebarLink key={item.path} item={item} />
                        ))}
                    </nav>
                </div>

                <div className="sidebar-group">
                    <div className="sidebar-section-label">
                        OBSERVABILITY
                    </div>

                    <nav className="sidebar-nav">
                        {upcomingItems.map(({ label, icon: Icon }) => (
                            <div
                                className="sidebar-link sidebar-link-upcoming"
                                key={label}
                                title={`${label} will be available in a future update`}
                            >
                                <Icon size={18} strokeWidth={1.8} />
                                <span>{label}</span>
                                <span className="sidebar-coming-soon">SOON</span>
                            </div>
                        ))}
                    </nav>
                </div>

                <div className="sidebar-group">
                    <div className="sidebar-section-label">
                        ACCOUNT
                    </div>

                    <nav className="sidebar-nav">
                        <SidebarLink
                            item={{
                                label: "Settings",
                                path: "/settings",
                                icon: Settings
                            }}
                        />
                    </nav>
                </div>
            </div>

            <div className="sidebar-bottom">
                <div className="sidebar-status">
                    <div className="sidebar-status-icon">
                        <ShieldCheck size={17} />
                    </div>

                    <div>
                        <strong>System monitoring</strong>
                        <span>Monitoring worker active</span>
                    </div>

                    <span className="sidebar-status-dot" />
                </div>

                <div className="sidebar-version">
                    AlertMesh <span>•</span> Development
                </div>
            </div>
        </aside>
    );
};

export default Sidebar;
