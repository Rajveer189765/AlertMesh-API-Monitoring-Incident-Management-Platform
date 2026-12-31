
import { useCallback, useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";

import {
    Activity,
    AlertCircle,
    CheckCircle2,
    Clock3,
    RefreshCw,
    Search,
    ShieldAlert
} from "lucide-react";

import api from "../services/api";
import Sidebar from "../components/layout/Sidebar";
import Navbar from "../components/layout/Navbar";

import "./Dashboard.css";
import "./MonitorPages.css";
import "./IncidentPages.css";

const formatDate = (date) => {
    if (!date) return "Not available";

    const parsed = new Date(date);

    return Number.isNaN(parsed.getTime())
        ? "Not available"
        : parsed.toLocaleString();
};

const getStatusClass = (status) => {
    switch (status) {
        case "OPEN":
            return "incident-status-open";
        case "ACKNOWLEDGED":
            return "incident-status-acknowledged";
        case "INVESTIGATING":
            return "incident-status-investigating";
        case "RESOLVED":
            return "incident-status-resolved";
        default:
            return "incident-status-unknown";
    }
};

const Incidents = () => {
    const navigate = useNavigate();

    const [incidents, setIncidents] = useState([]);
    const [statusFilter, setStatusFilter] = useState("ALL");
    const [search, setSearch] = useState("");

    const [loading, setLoading] = useState(true);
    const [refreshing, setRefreshing] = useState(false);
    const [error, setError] = useState("");

    const fetchIncidents = useCallback(async (showLoading = false) => {
        if (showLoading) {
            setLoading(true);
        } else {
            setRefreshing(true);
        }

        setError("");

        try {
            const response = await api.get("/incidents");

            setIncidents(response.data.incidents || []);
        } catch (err) {
            setError(
                err.response?.data?.message ||
                "Unable to load incidents."
            );
        } finally {
            setLoading(false);
            setRefreshing(false);
        }
    }, []);

    useEffect(() => {
        fetchIncidents(true);

        const interval = setInterval(() => {
            fetchIncidents(false);
        }, 30000);

        return () => clearInterval(interval);
    }, [fetchIncidents]);

    const counts = useMemo(() => ({
        ALL: incidents.length,
        OPEN: incidents.filter((i) => i.status === "OPEN").length,
        ACKNOWLEDGED: incidents.filter(
            (i) => i.status === "ACKNOWLEDGED"
        ).length,
        INVESTIGATING: incidents.filter(
            (i) => i.status === "INVESTIGATING"
        ).length,
        RESOLVED: incidents.filter(
            (i) => i.status === "RESOLVED"
        ).length
    }), [incidents]);

    const filteredIncidents = useMemo(() => {
        return incidents.filter((incident) => {
            const matchesStatus =
                statusFilter === "ALL" ||
                incident.status === statusFilter;

            const matchesSearch =
                incident.title?.toLowerCase().includes(search.toLowerCase()) ||
                incident.id?.toLowerCase().includes(search.toLowerCase());

            return matchesStatus && matchesSearch;
        });
    }, [incidents, statusFilter, search]);

    if (loading) {
        return (
            <div className="dashboard-layout">
                <Sidebar />

                <main className="dashboard-main">
                    <Navbar />

                    <div className="dashboard-content monitor-loading">
                        <RefreshCw size={26} className="spin" />
                        <p>Loading incidents...</p>
                    </div>
                </main>
            </div>
        );
    }

    return (
        <div className="dashboard-layout">
            <Sidebar />

            <main className="dashboard-main">
                <Navbar />

                <div className="dashboard-content monitor-page incident-page">

                    <section className="monitor-page-header">
                        <div>
                            <span className="dashboard-eyebrow">
                                INCIDENT MANAGEMENT
                            </span>

                            <h1>Incidents</h1>

                            <p className="incident-page-description">
                                Track, investigate, and resolve service incidents.
                            </p>
                        </div>

                        <button
                            className="refresh-button"
                            onClick={() => fetchIncidents(false)}
                            disabled={refreshing}
                        >
                            <RefreshCw
                                size={16}
                                className={refreshing ? "spin" : ""}
                            />
                            Refresh
                        </button>
                    </section>

                    {error && (
                        <div className="dashboard-error">
                            <AlertCircle size={18} />
                            {error}
                        </div>
                    )}

                    <section className="incident-stats-grid">

                        {/* Total incidents */}
                        <div className="incident-stat-card">
                            <div className="incident-stat-icon blue">
                                <Activity size={20} />
                            </div>
                            <span>Total incidents</span>
                            <strong>{counts.ALL}</strong>
                        </div>

                        {/* Open */}
                        <div className="incident-stat-card">
                            <div className="incident-stat-icon red">
                                <AlertCircle size={20} />
                            </div>
                            <span>Open</span>
                            <strong>{counts.OPEN}</strong>
                        </div>

                        {/* Acknowledged */}
                        <div className="incident-stat-card">
                            <div className="incident-stat-icon yellow">
                                <ShieldAlert size={20} />
                            </div>
                            <span>Acknowledged</span>
                            <strong>{counts.ACKNOWLEDGED}</strong>
                        </div>

                        {/* Investigating */}
                        <div className="incident-stat-card">
                            <div className="incident-stat-icon orange">
                                <Clock3 size={20} />
                            </div>
                            <span>Investigating</span>
                            <strong>{counts.INVESTIGATING}</strong>
                        </div>

                        {/* Resolved */}
                        <div className="incident-stat-card">
                            <div className="incident-stat-icon green">
                                <CheckCircle2 size={20} />
                            </div>
                            <span>Resolved</span>
                            <strong>{counts.RESOLVED}</strong>
                        </div>

                    </section>

                    <section className="dashboard-panel incident-list-panel">
                        <div className="incident-toolbar">

                            <div className="incident-filters">
                                {[
                                    ["ALL", "All"],
                                    ["OPEN", "Open"],
                                    ["ACKNOWLEDGED", "Acknowledged"],
                                    ["INVESTIGATING", "Investigating"],
                                    ["RESOLVED", "Resolved"]
                                ].map(([value, label]) => (
                                    <button
                                        key={value}
                                        className={`incident-filter-button ${statusFilter === value ? "active" : ""
                                            }`}
                                        onClick={() => setStatusFilter(value)}
                                    >
                                        {label}
                                        <span>{counts[value]}</span>
                                    </button>
                                ))}
                            </div>

                            <div className="incident-search">
                                <Search size={17} />

                                <input
                                    type="text"
                                    placeholder="Search incidents..."
                                    value={search}
                                    onChange={(event) =>
                                        setSearch(event.target.value)
                                    }
                                />
                            </div>
                        </div>

                        {filteredIncidents.length === 0 ? (
                            <div className="incident-empty-state">
                                <ShieldAlert size={34} />

                                <h3>
                                    {incidents.length === 0
                                        ? "No incidents yet"
                                        : "No matching incidents"}
                                </h3>

                                <p>
                                    {incidents.length === 0
                                        ? "When a monitor reaches its failure threshold, incidents will appear here."
                                        : "Try changing your status filter or search term."}
                                </p>
                            </div>
                        ) : (
                            <div className="incident-table-wrapper">
                                <table className="incident-table">
                                    <thead>
                                        <tr>
                                            <th>Incident</th>
                                            <th>Status</th>
                                            <th>Detected at</th>
                                            <th>Escalation level</th>
                                            <th>Resolved at</th>
                                        </tr>
                                    </thead>

                                    <tbody>
                                        {filteredIncidents.map((incident) => (
                                            <tr
                                                key={incident.id}
                                                onClick={() =>
                                                    navigate(`/incidents/${incident.id}`)
                                                }
                                            >
                                                <td>
                                                    <div className="incident-title-cell">
                                                        <strong>
                                                            {incident.title}
                                                        </strong>

                                                        <small>
                                                            ID: {incident.id.slice(0, 8)}...
                                                        </small>
                                                    </div>
                                                </td>

                                                <td>
                                                    <span className={`incident-status ${getStatusClass(incident.status)}`}>
                                                        {incident.status}
                                                    </span>
                                                </td>

                                                <td>
                                                    {formatDate(
                                                        incident.detected_at ||
                                                        incident.created_at
                                                    )}
                                                </td>

                                                <td>
                                                    Level {incident.escalation_level}
                                                </td>

                                                <td>
                                                    {formatDate(incident.resolved_at)}
                                                </td>
                                            </tr>
                                        ))}
                                    </tbody>
                                </table>
                            </div>
                        )}

                        <div className="incident-list-footer">
                            Showing {filteredIncidents.length} of {incidents.length} incidents
                        </div>
                    </section>

                </div>
            </main>
        </div>
    );
};

export default Incidents;
