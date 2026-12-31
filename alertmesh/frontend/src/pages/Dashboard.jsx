
import { useCallback, useEffect, useState } from "react";
import {
    Activity,
    AlertCircle,
    AlertTriangle,
    CheckCircle2,
    Clock3,
    ExternalLink,
    LogOut,
    RefreshCw,
    Server
} from "lucide-react";

import { useAuth } from "../context/AuthContext";
import api from "../services/api";

import Sidebar from "../components/layout/Sidebar";
import Navbar from "../components/layout/Navbar";

import "./Dashboard.css";

const ACTIVE_INCIDENT_STATUSES = [
    "OPEN",
    "ACKNOWLEDGED",
    "INVESTIGATING"
];

const normalizeStatus = (status) =>
    String(status || "UNKNOWN").toUpperCase();

const formatDate = (date) => {
    if (!date) return "Not available";

    const parsedDate = new Date(date);

    if (Number.isNaN(parsedDate.getTime())) {
        return "Not available";
    }

    return parsedDate.toLocaleString();
};

const StatCard = ({ title, value, icon: Icon, color, description }) => (
    <div className="stat-card">
        <div className="stat-card-top">
            <span>{title}</span>

            <div className={`stat-icon ${color}`}>
                <Icon size={20} />
            </div>
        </div>

        <div className="stat-value">{value}</div>
        <div className="stat-description">{description}</div>
    </div>
);

const StatusBadge = ({ status }) => {
    const normalized = normalizeStatus(status);

    let className = "status-unknown";

    if (["HEALTHY", "UP", "RESOLVED"].includes(normalized)) {
        className = "status-healthy";
    } else if (["DEGRADED", "ACKNOWLEDGED", "INVESTIGATING"].includes(normalized)) {
        className = "status-degraded";
    } else if (["DOWN", "OPEN"].includes(normalized)) {
        className = "status-down";
    }

    return (
        <span className={`status-badge ${className}`}>
            <span className="status-dot" />
            {normalized}
        </span>
    );
};

const Dashboard = () => {
    const { user, logout } = useAuth();

    const [monitors, setMonitors] = useState([]);
    const [incidents, setIncidents] = useState([]);

    const [loading, setLoading] = useState(true);
    const [refreshing, setRefreshing] = useState(false);
    const [error, setError] = useState("");
    const [lastUpdated, setLastUpdated] = useState(null);

    const fetchDashboardData = useCallback(async (showLoading = false) => {
        if (showLoading) {
            setLoading(true);
        } else {
            setRefreshing(true);
        }

        setError("");

        try {
            const [monitorResponse, incidentResponse] = await Promise.all([
                api.get("/monitors"),
                api.get("/incidents")
            ]);

            setMonitors(monitorResponse.data.monitors || []);
            setIncidents(incidentResponse.data.incidents || []);
            setLastUpdated(new Date());

        } catch (err) {
            console.error("Dashboard fetch error:", err);

            setError(
                err.response?.data?.message ||
                "Unable to load dashboard data. Please try again."
            );
        } finally {
            setLoading(false);
            setRefreshing(false);
        }
    }, []);

    useEffect(() => {
        fetchDashboardData(true);

        const interval = setInterval(() => {
            fetchDashboardData(false);
        }, 30000);

        return () => clearInterval(interval);
    }, [fetchDashboardData]);

    const totalMonitors = monitors.length;

    const healthyMonitors = monitors.filter((monitor) =>
        ["HEALTHY", "UP"].includes(normalizeStatus(monitor.current_status))
    ).length;

    const degradedMonitors = monitors.filter((monitor) =>
        normalizeStatus(monitor.current_status) === "DEGRADED"
    ).length;

    const downMonitors = monitors.filter((monitor) =>
        normalizeStatus(monitor.current_status) === "DOWN"
    ).length;

    const activeIncidents = incidents.filter((incident) =>
        ACTIVE_INCIDENT_STATUSES.includes(normalizeStatus(incident.status))
    );

    const recentIncidents = incidents.slice(0, 5);
    const recentMonitors = monitors.slice(0, 6);

    const handleLogout = async () => {
        await logout();
    };

    return (
        <div className="dashboard-layout">
            <Sidebar />

            <main className="dashboard-main">
                <Navbar />

                <div className="dashboard-content">
                    <section className="dashboard-welcome">
                        <div>
                            <span className="dashboard-eyebrow">
                                MONITORING OVERVIEW
                            </span>

                            <h1>Welcome back, {user?.name || "User"}</h1>

                            <p>
                                Here's what's happening with your services.
                            </p>
                        </div>

                        <button
                            className="refresh-button"
                            onClick={() => fetchDashboardData(false)}
                            disabled={refreshing}
                        >
                            <RefreshCw
                                size={16}
                                className={refreshing ? "spin" : ""}
                            />
                            {refreshing ? "Refreshing..." : "Refresh"}
                        </button>
                    </section>

                    {error && (
                        <div className="dashboard-error">
                            <AlertCircle size={18} />
                            <span>{error}</span>

                            <button onClick={() => fetchDashboardData(true)}>
                                Retry
                            </button>
                        </div>
                    )}

                    {loading ? (
                        <div className="dashboard-loading">
                            <RefreshCw size={25} className="spin" />
                            <p>Loading your monitoring data...</p>
                        </div>
                    ) : (
                        <>
                            <section className="stats-grid">
                                <StatCard
                                    title="Total monitors"
                                    value={totalMonitors}
                                    icon={Server}
                                    color="blue"
                                    description="Configured monitors"
                                />

                                <StatCard
                                    title="Healthy"
                                    value={healthyMonitors}
                                    icon={CheckCircle2}
                                    color="green"
                                    description="Operating normally"
                                />

                                <StatCard
                                    title="Degraded"
                                    value={degradedMonitors}
                                    icon={AlertTriangle}
                                    color="orange"
                                    description="Experiencing issues"
                                />

                                <StatCard
                                    title="Down"
                                    value={downMonitors}
                                    icon={AlertCircle}
                                    color="red"
                                    description="Currently failing"
                                />
                            </section>

                            <section className="dashboard-grid">
                                <div className="dashboard-panel monitor-panel">
                                    <div className="panel-header">
                                        <div>
                                            <h3>Monitor overview</h3>
                                            <p>
                                                Current status of your monitored services
                                            </p>
                                        </div>

                                        <span className="panel-count">
                                            {totalMonitors} monitors
                                        </span>
                                    </div>

                                    {recentMonitors.length === 0 ? (
                                        <div className="empty-state">
                                            <Activity size={30} />
                                            <h4>No monitors yet</h4>
                                            <p>
                                                Your configured monitors will appear here.
                                            </p>
                                        </div>
                                    ) : (
                                        <div className="monitor-list">
                                            {recentMonitors.map((monitor) => (
                                                <div
                                                    className="monitor-row"
                                                    key={monitor.id}
                                                >
                                                    <div className="monitor-info">
                                                        <div className="monitor-icon">
                                                            <Server size={18} />
                                                        </div>

                                                        <div>
                                                            <strong>
                                                                {monitor.name || "Unnamed monitor"}
                                                            </strong>
                                                            <span>{monitor.url}</span>
                                                        </div>
                                                    </div>

                                                    <StatusBadge
                                                        status={monitor.current_status}
                                                    />
                                                </div>
                                            ))}
                                        </div>
                                    )}
                                </div>

                                <div className="dashboard-panel incident-panel">
                                    <div className="panel-header">
                                        <div>
                                            <h3>Active incidents</h3>
                                            <p>
                                                Issues that need attention
                                            </p>
                                        </div>

                                        <span className="incident-count">
                                            {activeIncidents.length}
                                        </span>
                                    </div>

                                    {activeIncidents.length === 0 ? (
                                        <div className="empty-state">
                                            <CheckCircle2 size={30} />
                                            <h4>All clear</h4>
                                            <p>
                                                No active incidents at the moment.
                                            </p>
                                        </div>
                                    ) : (
                                        <div className="incident-list">
                                            {activeIncidents.slice(0, 5).map((incident) => (
                                                <div
                                                    className="incident-row"
                                                    key={incident.id}
                                                >
                                                    <AlertTriangle
                                                        size={19}
                                                        className="incident-warning-icon"
                                                    />

                                                    <div className="incident-info">
                                                        <strong>
                                                            {incident.title || "Service incident"}
                                                        </strong>

                                                        <span>
                                                            {formatDate(incident.created_at)}
                                                        </span>
                                                    </div>

                                                    <StatusBadge status={incident.status} />
                                                </div>
                                            ))}
                                        </div>
                                    )}
                                </div>
                            </section>

                            <section className="dashboard-panel recent-panel">
                                <div className="panel-header">
                                    <div>
                                        <h3>Recent incidents</h3>
                                        <p>
                                            Latest incident activity across your services
                                        </p>
                                    </div>

                                    <span className="panel-count">
                                        {incidents.length} total
                                    </span>
                                </div>

                                {recentIncidents.length === 0 ? (
                                    <div className="empty-state">
                                        <CheckCircle2 size={30} />
                                        <h4>No incidents recorded</h4>
                                        <p>
                                            Incident history will appear here.
                                        </p>
                                    </div>
                                ) : (
                                    <div className="incident-table-wrapper">
                                        <table className="incident-table">
                                            <thead>
                                                <tr>
                                                    <th>Incident</th>
                                                    <th>Status</th>
                                                    <th>Created</th>
                                                </tr>
                                            </thead>

                                            <tbody>
                                                {recentIncidents.map((incident) => (
                                                    <tr key={incident.id}>
                                                        <td>
                                                            {incident.title || "Service incident"}
                                                        </td>

                                                        <td>
                                                            <StatusBadge
                                                                status={incident.status}
                                                            />
                                                        </td>

                                                        <td>
                                                            <span className="date-cell">
                                                                <Clock3 size={14} />
                                                                {formatDate(incident.created_at)}
                                                            </span>
                                                        </td>
                                                    </tr>
                                                ))}
                                            </tbody>
                                        </table>
                                    </div>
                                )}
                            </section>
                        </>
                    )}

                    <footer className="dashboard-footer">
                        <span>
                            {lastUpdated
                                ? `Last updated: ${lastUpdated.toLocaleTimeString()}`
                                : "Waiting for dashboard data"}
                        </span>

                        <button onClick={handleLogout} className="logout-button">
                            <LogOut size={16} />
                            Sign out
                        </button>
                    </footer>
                </div>
            </main>
        </div>
    );
};

export default Dashboard;
