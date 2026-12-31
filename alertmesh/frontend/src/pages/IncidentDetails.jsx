
import { useCallback, useEffect, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";

import {
    ArrowLeft,
    AlertCircle,
    CheckCircle2,
    Clock3,
    RefreshCw,
    ShieldAlert,
    User,
    Activity,
    Check,
    Server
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

const getEventIcon = (eventType) => {
    switch (eventType) {
        case "CREATED":
            return <ShieldAlert size={17} />;
        case "ACKNOWLEDGED":
            return <CheckCircle2 size={17} />;
        case "RESOLVED":
            return <Check size={17} />;
        default:
            return <Activity size={17} />;
    }
};

const IncidentDetails = () => {
    const { incidentId } = useParams();
    const navigate = useNavigate();

    const [incident, setIncident] = useState(null);
    const [loading, setLoading] = useState(true);
    const [refreshing, setRefreshing] = useState(false);
    const [actionLoading, setActionLoading] = useState("");
    const [error, setError] = useState("");
    const [successMessage, setSuccessMessage] = useState("");

    const fetchIncident = useCallback(async (showLoading = false) => {
        if (showLoading) {
            setLoading(true);
        } else {
            setRefreshing(true);
        }

        setError("");

        try {
            const response = await api.get(`/incidents/${incidentId}`);
            setIncident(response.data.incident);
        } catch (err) {
            setError(
                err.response?.data?.message ||
                "Unable to load incident details."
            );
        } finally {
            setLoading(false);
            setRefreshing(false);
        }
    }, [incidentId]);

    // Initial fetch and automatic refresh every 30 seconds.
    useEffect(() => {
        fetchIncident(true);

        const interval = setInterval(() => {
            fetchIncident(false);
        }, 30000);

        return () => clearInterval(interval);
    }, [fetchIncident]);

    const handleIncidentAction = async (action) => {
        if (action === "resolve") {
            const confirmed = window.confirm(
                "Are you sure you want to resolve this incident? This action will mark it as resolved."
            );

            if (!confirmed) return;
        }

        const actionLabel =
            action === "acknowledge" ? "acknowledging" : "resolving";

        setActionLoading(action);
        setError("");
        setSuccessMessage("");

        try {
            await api.patch(`/incidents/${incidentId}/${action}`);

            setSuccessMessage(
                action === "acknowledge"
                    ? "Incident acknowledged successfully."
                    : "Incident resolved successfully."
            );

            await fetchIncident(false);
        } catch (err) {
            setError(
                err.response?.data?.message ||
                `Unable to complete ${actionLabel} action.`
            );
        } finally {
            setActionLoading("");
        }
    };

    const isActive = incident &&
        ["OPEN", "ACKNOWLEDGED", "INVESTIGATING"].includes(incident.status);

    if (loading) {
        return (
            <div className="dashboard-layout">
                <Sidebar />

                <main className="dashboard-main">
                    <Navbar />

                    <div className="dashboard-content monitor-loading">
                        <RefreshCw size={26} className="spin" />
                        <p>Loading incident details...</p>
                    </div>
                </main>
            </div>
        );
    }

    if (!incident) {
        return (
            <div className="dashboard-layout">
                <Sidebar />

                <main className="dashboard-main">
                    <Navbar />

                    <div className="dashboard-content">
                        <div className="dashboard-error">
                            <AlertCircle size={18} />
                            {error || "Incident not found."}
                        </div>

                        <button
                            className="monitor-back-button"
                            onClick={() => navigate("/incidents")}
                        >
                            <ArrowLeft size={16} />
                            Back to incidents
                        </button>
                    </div>
                </main>
            </div>
        );
    }

    const events = incident.events || [];

    return (
        <div className="dashboard-layout">
            <Sidebar />

            <main className="dashboard-main">
                <Navbar />

                <div className="dashboard-content monitor-page incident-detail-page">

                    <button
                        className="monitor-back-button"
                        onClick={() => navigate("/incidents")}
                    >
                        <ArrowLeft size={17} />
                        Back to incidents
                    </button>

                    <section className="monitor-page-header incident-detail-header">
                        <div>
                            <span className="dashboard-eyebrow">
                                INCIDENT MANAGEMENT
                            </span>

                            <h1>{incident.title || "Incident details"}</h1>

                            <p className="incident-detail-id">
                                Incident ID: {incident.id}
                            </p>
                        </div>

                        <div className="incident-header-actions">
                            <span className={`incident-status ${getStatusClass(incident.status)}`}>
                                {incident.status}
                            </span>

                            <button
                                className="refresh-button"
                                onClick={() => fetchIncident(false)}
                                disabled={refreshing}
                            >
                                <RefreshCw
                                    size={16}
                                    className={refreshing ? "spin" : ""}
                                />
                                Refresh
                            </button>
                        </div>
                    </section>

                    {error && (
                        <div className="dashboard-error">
                            <AlertCircle size={18} />
                            {error}
                        </div>
                    )}

                    {successMessage && (
                        <div className="incident-success-message">
                            <CheckCircle2 size={18} />
                            {successMessage}
                        </div>
                    )}

                    <section className="incident-action-panel">
                        <div>
                            <h3>Incident actions</h3>
                            <p>
                                Update the incident status as you investigate and resolve the issue.
                            </p>
                        </div>

                        <div className="incident-action-buttons">
                            {incident.status === "OPEN" && (
                                <button
                                    className="incident-acknowledge-button"
                                    onClick={() => handleIncidentAction("acknowledge")}
                                    disabled={Boolean(actionLoading)}
                                >
                                    {actionLoading === "acknowledge"
                                        ? <RefreshCw size={16} className="spin" />
                                        : <CheckCircle2 size={16} />}
                                    Acknowledge
                                </button>
                            )}

                            {isActive && (
                                <button
                                    className="incident-resolve-button"
                                    onClick={() => handleIncidentAction("resolve")}
                                    disabled={Boolean(actionLoading)}
                                >
                                    {actionLoading === "resolve"
                                        ? <RefreshCw size={16} className="spin" />
                                        : <Check size={16} />}
                                    Resolve incident
                                </button>
                            )}

                            {incident.status === "RESOLVED" && (
                                <span className="incident-resolved-label">
                                    <CheckCircle2 size={17} />
                                    This incident has been resolved.
                                </span>
                            )}
                        </div>
                    </section>

                    <section className="incident-detail-grid">

                        <div className="dashboard-panel incident-information-panel">
                            <div className="panel-header">
                                <div>
                                    <h3>Incident information</h3>
                                    <p>Incident metadata and timestamps</p>
                                </div>
                            </div>

                            <div className="incident-information-list">
                                <div>
                                    <span>Status</span>
                                    <strong>
                                        <span className={`incident-status ${getStatusClass(incident.status)}`}>
                                            {incident.status}
                                        </span>
                                    </strong>
                                </div>

                                <div>
                                    <span>Escalation level</span>
                                    <strong>
                                        Level {incident.escalation_level ?? 1}
                                    </strong>
                                </div>

                                <div>
                                    <span>Project</span>
                                    <strong className="incident-metadata-value">
                                        {incident.project_name || incident.project_id || "Not available"}
                                    </strong>
                                </div>

                                <div>
                                    <span>Monitor</span>
                                    <strong className="incident-metadata-value">
                                        {incident.monitor_name || incident.monitor_id || "Not available"}
                                    </strong>
                                </div>

                                {incident.monitor_url && (
                                    <div>
                                        <span>Monitor URL</span>
                                        <strong className="incident-metadata-value">
                                            {incident.monitor_url}
                                        </strong>
                                    </div>
                                )}

                                <div>
                                    <span>Detected at</span>
                                    <strong>
                                        {formatDate(incident.detected_at || incident.created_at)}
                                    </strong>
                                </div>

                                <div>
                                    <span>Acknowledged at</span>
                                    <strong>{formatDate(incident.acknowledged_at)}</strong>
                                </div>

                                <div>
                                    <span>Resolved at</span>
                                    <strong>{formatDate(incident.resolved_at)}</strong>
                                </div>

                                <div>
                                    <span>Last updated</span>
                                    <strong>{formatDate(incident.updated_at)}</strong>
                                </div>
                            </div>
                        </div>

                        <div className="dashboard-panel incident-description-panel">
                            <div className="panel-header">
                                <div>
                                    <h3>Description</h3>
                                    <p>Incident context</p>
                                </div>
                            </div>

                            <div className="incident-description-content">
                                <AlertCircle size={22} />

                                <p>
                                    {incident.description ||
                                        "No additional description was provided for this incident."}
                                </p>
                            </div>
                        </div>
                    </section>

                    <section className="dashboard-panel incident-timeline-panel">
                        <div className="panel-header">
                            <div>
                                <h3>Incident timeline</h3>
                                <p>
                                    History of events associated with this incident
                                </p>
                            </div>

                            <span className="panel-count">
                                {events.length} events
                            </span>
                        </div>

                        {events.length === 0 ? (
                            <div className="incident-empty-state">
                                <Clock3 size={32} />
                                <h3>No events recorded</h3>
                                <p>Incident activity will appear here.</p>
                            </div>
                        ) : (
                            <div className="incident-timeline">
                                {events.map((event, index) => {
                                    const isSystemEvent = !event.actor_user_id;

                                    return (
                                        <div
                                            className={`incident-timeline-item ${
                                                isSystemEvent
                                                    ? "incident-event-system"
                                                    : "incident-event-user"
                                            }`}
                                            key={event.id || `${event.event_type}-${index}`}
                                        >
                                            <div className="incident-timeline-marker">
                                                {getEventIcon(event.event_type)}
                                            </div>

                                            <div className="incident-timeline-content">
                                                <div className="incident-event-heading">
                                                    <strong>
                                                        {String(event.event_type || "EVENT")
                                                            .replaceAll("_", " ")}
                                                    </strong>

                                                    <span>
                                                        {formatDate(event.created_at)}
                                                    </span>
                                                </div>

                                                <p>
                                                    {event.message || "Incident event recorded."}
                                                </p>

                                                <small>
                                                    {isSystemEvent
                                                        ? <Server size={13} />
                                                        : <User size={13} />}
                                                    {event.actor_name || "System"}
                                                    <span className="incident-event-origin">
                                                        {isSystemEvent ? "System event" : "User action"}
                                                    </span>
                                                </small>
                                            </div>
                                        </div>
                                    );
                                })}
                            </div>
                        )}
                    </section>

                </div>
            </main>
        </div>
    );
};

export default IncidentDetails;
