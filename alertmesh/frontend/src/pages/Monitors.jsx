
import { useCallback, useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
    Activity,
    AlertCircle,
    CheckCircle2,
    Clock3,
    ExternalLink,
    RefreshCw,
    Search,
    Server,
    XCircle
} from "lucide-react";

import api from "../services/api";
import Sidebar from "../components/layout/Sidebar";
import Navbar from "../components/layout/Navbar";

import "./Dashboard.css";
import "./MonitorPages.css";

const normalizeStatus = (status) =>
    String(status || "UNKNOWN").toUpperCase();

const formatDate = (date) => {
    if (!date) return "Never";

    const parsed = new Date(date);

    return Number.isNaN(parsed.getTime())
        ? "Not available"
        : parsed.toLocaleString();
};

const StatusBadge = ({ status }) => {
    const normalized = normalizeStatus(status);

    let className = "status-unknown";

    if (["HEALTHY", "UP"].includes(normalized)) {
        className = "status-healthy";
    } else if (normalized === "DEGRADED") {
        className = "status-degraded";
    } else if (["DOWN", "ERROR"].includes(normalized)) {
        className = "status-down";
    }

    return (
        <span className={`status-badge ${className}`}>
            <span className="status-dot" />
            {normalized}
        </span>
    );
};

const Monitors = () => {
    const navigate = useNavigate();

    const [monitors, setMonitors] = useState([]);
    const [loading, setLoading] = useState(true);
    const [refreshing, setRefreshing] = useState(false);
    const [error, setError] = useState("");
    const [search, setSearch] = useState("");

    const fetchMonitors = useCallback(async (showLoading = false) => {
        if (showLoading) {
            setLoading(true);
        } else {
            setRefreshing(true);
        }

        setError("");

        try {
            const response = await api.get("/monitors");
            setMonitors(response.data.monitors || []);
        } catch (err) {
            setError(
                err.response?.data?.message ||
                "Unable to load monitors."
            );
        } finally {
            setLoading(false);
            setRefreshing(false);
        }
    }, []);

    useEffect(() => {
        fetchMonitors(true);

        const interval = setInterval(() => {
            fetchMonitors(false);
        }, 30000);

        return () => clearInterval(interval);
    }, [fetchMonitors]);

    const filteredMonitors = useMemo(() => {
        const query = search.toLowerCase().trim();

        if (!query) return monitors;

        return monitors.filter((monitor) =>
            [
                monitor.name,
                monitor.url,
                monitor.method,
                monitor.current_status
            ].some((value) =>
                String(value || "").toLowerCase().includes(query)
            )
        );
    }, [monitors, search]);

    const healthyCount = monitors.filter((monitor) =>
        ["HEALTHY", "UP"].includes(normalizeStatus(monitor.current_status))
    ).length;

    const downCount = monitors.filter((monitor) =>
        normalizeStatus(monitor.current_status) === "DOWN"
    ).length;

    const degradedCount = monitors.filter((monitor) =>
        normalizeStatus(monitor.current_status) === "DEGRADED"
    ).length;

    return (
        <div className="dashboard-layout">
            <Sidebar />

            <main className="dashboard-main">
                <Navbar />

                <div className="dashboard-content monitor-page">
                    <section className="monitor-page-header">
                        <div>
                            <span className="dashboard-eyebrow">
                                MONITORING
                            </span>

                            <h1>Monitors</h1>

                            <p>
                                Monitor the availability and performance
                                of your endpoints.
                            </p>
                        </div>

                        <button
                            className="refresh-button"
                            onClick={() => fetchMonitors(false)}
                            disabled={refreshing}
                        >
                            <RefreshCw
                                size={16}
                                className={refreshing ? "spin" : ""}
                            />
                            {refreshing ? "Refreshing..." : "Refresh"}
                        </button>
                    </section>

                    <section className="monitor-summary-grid">
                        <div className="monitor-summary-card">
                            <Server size={20} />
                            <span>Total monitors</span>
                            <strong>{monitors.length}</strong>
                        </div>

                        <div className="monitor-summary-card">
                            <CheckCircle2 size={20} />
                            <span>Healthy</span>
                            <strong>{healthyCount}</strong>
                        </div>

                        <div className="monitor-summary-card">
                            <AlertCircle size={20} />
                            <span>Degraded</span>
                            <strong>{degradedCount}</strong>
                        </div>

                        <div className="monitor-summary-card">
                            <XCircle size={20} />
                            <span>Down</span>
                            <strong>{downCount}</strong>
                        </div>
                    </section>

                    {error && (
                        <div className="dashboard-error">
                            <AlertCircle size={18} />
                            <span>{error}</span>

                            <button onClick={() => fetchMonitors(true)}>
                                Retry
                            </button>
                        </div>
                    )}

                    <section className="dashboard-panel monitors-panel">
                        <div className="panel-header">
                            <div>
                                <h3>All monitors</h3>
                                <p>
                                    Your configured endpoint monitors
                                </p>
                            </div>

                            <span className="panel-count">
                                {filteredMonitors.length} monitors
                            </span>
                        </div>

                        <div className="monitor-search">
                            <Search size={17} />

                            <input
                                type="text"
                                placeholder="Search by name, URL or status..."
                                value={search}
                                onChange={(event) =>
                                    setSearch(event.target.value)
                                }
                            />
                        </div>

                        {loading ? (
                            <div className="monitor-loading">
                                <RefreshCw size={24} className="spin" />
                                <p>Loading monitors...</p>
                            </div>
                        ) : filteredMonitors.length === 0 ? (
                            <div className="empty-state">
                                <Activity size={32} />

                                <h4>
                                    {monitors.length === 0
                                        ? "No monitors created"
                                        : "No matching monitors"}
                                </h4>

                                <p>
                                    {monitors.length === 0
                                        ? "Create a monitor from one of your project's services."
                                        : "Try a different search term."}
                                </p>
                            </div>
                        ) : (
                            <div className="monitor-table-wrapper">
                                <table className="monitor-table">
                                    <thead>
                                        <tr>
                                            <th>Monitor</th>
                                            <th>Method</th>
                                            <th>Status</th>
                                            <th>Interval</th>
                                            <th>Last checked</th>
                                            <th></th>
                                        </tr>
                                    </thead>

                                    <tbody>
                                        {filteredMonitors.map((monitor) => (
                                            <tr
                                                key={monitor.id}
                                                onClick={() =>
                                                    navigate(`/monitors/${monitor.id}`)
                                                }
                                            >
                                                <td>
                                                    <div className="monitor-table-name">
                                                        <div className="monitor-table-icon">
                                                            <Server size={18} />
                                                        </div>

                                                        <div>
                                                            <strong>
                                                                {monitor.name}
                                                            </strong>

                                                            <span>
                                                                {monitor.url}
                                                            </span>
                                                        </div>
                                                    </div>
                                                </td>

                                                <td>
                                                    <span className="method-badge">
                                                        {monitor.method}
                                                    </span>
                                                </td>

                                                <td>
                                                    <StatusBadge
                                                        status={monitor.current_status}
                                                    />
                                                </td>

                                                <td>
                                                    {monitor.interval_seconds}s
                                                </td>

                                                <td>
                                                    <span className="monitor-last-checked">
                                                        <Clock3 size={14} />
                                                        {formatDate(monitor.last_checked_at)}
                                                    </span>
                                                </td>

                                                <td>
                                                    <ExternalLink
                                                        size={17}
                                                        className="monitor-open-icon"
                                                    />
                                                </td>
                                            </tr>
                                        ))}
                                    </tbody>
                                </table>
                            </div>
                        )}
                    </section>
                </div>
            </main>
        </div>
    );
};

export default Monitors;
