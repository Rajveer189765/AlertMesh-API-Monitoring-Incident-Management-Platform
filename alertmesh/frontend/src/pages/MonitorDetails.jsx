
import { useCallback, useEffect, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";

import {
    Activity,
    ArrowLeft,
    CheckCircle2,
    Clock3,
    RefreshCw,
    XCircle,
    AlertCircle
} from "lucide-react";

import {
    ResponsiveContainer,
    LineChart,
    Line,
    XAxis,
    YAxis,
    CartesianGrid,
    Tooltip
} from "recharts";

import api from "../services/api";
import Sidebar from "../components/layout/Sidebar";
import Navbar from "../components/layout/Navbar";

import "./Dashboard.css";
import "./MonitorPages.css";

const formatDate = (date) => {
    if (!date) return "Not available";

    const parsed = new Date(date);

    return Number.isNaN(parsed.getTime())
        ? "Not available"
        : parsed.toLocaleString();
};

const formatDuration = (value) => {
    if (value === null || value === undefined) return "N/A";
    return `${value} ms`;
};

const StatusBadge = ({ status }) => {
    const normalized = String(status || "UNKNOWN").toUpperCase();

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

const MonitorDetails = () => {
    const { monitorId } = useParams();
    const navigate = useNavigate();

    const [monitor, setMonitor] = useState(null);
    const [stats, setStats] = useState(null);
    const [checks, setChecks] = useState([]);
    const [chartPoints, setChartPoints] = useState([]);

    const [period, setPeriod] = useState("24h");
    const [limit] = useState(20);
    const [offset, setOffset] = useState(0);
    const [total, setTotal] = useState(0);
    const [hasMore, setHasMore] = useState(false);

    const [loading, setLoading] = useState(true);
    const [refreshing, setRefreshing] = useState(false);
    const [error, setError] = useState("");

    const fetchMonitorData = useCallback(async (showLoading = false) => {
        if (showLoading) {
            setLoading(true);
        } else {
            setRefreshing(true);
        }

        setError("");

        try {
            const [
                monitorResponse,
                statsResponse,
                checksResponse,
                chartResponse
            ] = await Promise.all([
                api.get(`/monitors/${monitorId}`),

                api.get(
                    `/monitors/${monitorId}/stats?period=${period}`
                ),

                api.get(
                    `/monitors/${monitorId}/checks?limit=${limit}&offset=${offset}`
                ),

                api.get(
                    `/monitors/${monitorId}/chart?period=${period}`
                )
            ]);

            setMonitor(monitorResponse.data.monitor);
            setStats(statsResponse.data.stats);

            setChecks(checksResponse.data.checks || []);
            setTotal(checksResponse.data.pagination?.total ?? 0);
            setHasMore(
                checksResponse.data.pagination?.hasMore ?? false
            );

            setChartPoints(chartResponse.data.chart?.data || []);

        } catch (err) {
            setError(
                err.response?.data?.message ||
                "Unable to load monitor details."
            );
        } finally {
            setLoading(false);
            setRefreshing(false);
        }
    }, [monitorId, period, limit, offset]);

    useEffect(() => {
        fetchMonitorData(true);

        const interval = setInterval(() => {
            fetchMonitorData(false);
        }, 30000);

        return () => clearInterval(interval);
    }, [fetchMonitorData]);

    // Chart data comes from the dedicated aggregation API.
    // It is independent of the paginated check history.
    const chartData = chartPoints
        .filter((point) => point.averageResponseTime !== null &&
            point.averageResponseTime !== undefined)
        .map((point) => {
            const timestamp = new Date(point.timestamp);

            return {
                time: period === "30d"
                    ? timestamp.toLocaleDateString([], {
                        day: "numeric",
                        month: "short"
                    })
                    : timestamp.toLocaleTimeString([], {
                        hour: "2-digit",
                        minute: "2-digit"
                    }),
                responseTime: point.averageResponseTime,
                totalChecks: point.totalChecks,
                successfulChecks: point.successfulChecks,
                failedChecks: point.failedChecks
            };
        });

    if (loading) {
        return (
            <div className="dashboard-layout">
                <Sidebar />

                <main className="dashboard-main">
                    <Navbar />

                    <div className="dashboard-content monitor-loading">
                        <RefreshCw size={26} className="spin" />
                        <p>Loading monitor details...</p>
                    </div>
                </main>
            </div>
        );
    }

    if (error && !monitor) {
        return (
            <div className="dashboard-layout">
                <Sidebar />

                <main className="dashboard-main">
                    <Navbar />

                    <div className="dashboard-content">
                        <div className="dashboard-error">
                            <AlertCircle size={18} />
                            {error}
                        </div>

                        <button
                            className="monitor-back-button"
                            onClick={() => navigate("/monitors")}
                        >
                            <ArrowLeft size={16} />
                            Back to monitors
                        </button>
                    </div>
                </main>
            </div>
        );
    }

    if (!monitor) return null;

    return (
        <div className="dashboard-layout">
            <Sidebar />

            <main className="dashboard-main">
                <Navbar />

                <div className="dashboard-content monitor-page">
                    <button
                        className="monitor-back-button"
                        onClick={() => navigate("/monitors")}
                    >
                        <ArrowLeft size={17} />
                        Back to monitors
                    </button>

                    <section className="monitor-page-header">
                        <div>
                            <span className="dashboard-eyebrow">
                                MONITOR DETAILS
                            </span>

                            <h1>{monitor.name}</h1>

                            <p className="monitor-detail-url">
                                {monitor.url}
                            </p>
                        </div>

                        <div className="monitor-header-actions">
                            <StatusBadge status={monitor.current_status} />

                            <button
                                className="refresh-button"
                                onClick={() => fetchMonitorData(false)}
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

                    <section className="monitor-stats-grid">
                        <div className="monitor-stat-card">
                            <div className="monitor-stat-icon green">
                                <CheckCircle2 size={20} />
                            </div>

                            <span>Uptime</span>

                            <strong>
                                {stats?.uptimePercentage === null ||
                                stats?.uptimePercentage === undefined
                                    ? "N/A"
                                    : `${stats.uptimePercentage}%`}
                            </strong>

                            <small>
                                During the selected period
                            </small>
                        </div>

                        <div className="monitor-stat-card">
                            <div className="monitor-stat-icon blue">
                                <Activity size={20} />
                            </div>

                            <span>Total checks</span>

                            <strong>{stats?.totalChecks ?? 0}</strong>

                            <small>Recorded health checks</small>
                        </div>

                        <div className="monitor-stat-card">
                            <div className="monitor-stat-icon purple">
                                <Clock3 size={20} />
                            </div>

                            <span>Average response</span>

                            <strong>
                                {formatDuration(stats?.averageResponseTime)}
                            </strong>

                            <small>Average response time</small>
                        </div>

                        <div className="monitor-stat-card">
                            <div className="monitor-stat-icon red">
                                <XCircle size={20} />
                            </div>

                            <span>Failed checks</span>

                            <strong>{stats?.failedChecks ?? 0}</strong>

                            <small>
                                {stats?.successfulChecks ?? 0} successful checks
                            </small>
                        </div>
                    </section>

                    <section className="dashboard-panel monitor-chart-panel">
                        <div className="panel-header">
                            <div>
                                <h3>Response time</h3>
                                <p>
                                    Average response time per {
                                        period === "30d" ? "day" : "hour"
                                    }
                                </p>
                            </div>

                            <select
                                className="monitor-period-select"
                                value={period}
                                onChange={(event) => {
                                    setPeriod(event.target.value);
                                    setOffset(0);
                                }}
                            >
                                <option value="24h">Last 24 hours</option>
                                <option value="7d">Last 7 days</option>
                                <option value="30d">Last 30 days</option>
                            </select>
                        </div>

                        {chartData.length === 0 ? (
                            <div className="monitor-chart-empty">
                                <Activity size={30} />
                                <p>No response-time data available yet.</p>
                            </div>
                        ) : (
                            <div className="monitor-chart">
                                <ResponsiveContainer width="100%" height="100%">
                                    <LineChart
                                        data={chartData}
                                        margin={{
                                            top: 15,
                                            right: 20,
                                            left: 5,
                                            bottom: 5
                                        }}
                                    >
                                        <CartesianGrid
                                            strokeDasharray="3 3"
                                            stroke="#293447"
                                        />

                                        <XAxis
                                            dataKey="time"
                                            stroke="#8c98ab"
                                            tick={{ fontSize: 11 }}
                                        />

                                        <YAxis
                                            stroke="#8c98ab"
                                            tick={{ fontSize: 11 }}
                                            unit=" ms"
                                        />

                                        <Tooltip
                                            contentStyle={{
                                                background: "#111b2b",
                                                border: "1px solid #293447",
                                                borderRadius: "8px",
                                                color: "#fff"
                                            }}
                                            formatter={(value, name, item) => {
                                                if (name === "responseTime") {
                                                    return [
                                                        `${value} ms`,
                                                        "Average response"
                                                    ];
                                                }

                                                return [value, name];
                                            }}
                                            labelFormatter={(label, payload) => {
                                                const point = payload?.[0]?.payload;

                                                return point
                                                    ? `${label} | ${point.totalChecks} checks`
                                                    : label;
                                            }}
                                        />

                                        <Line
                                            type="monotone"
                                            dataKey="responseTime"
                                            name="responseTime"
                                            stroke="#60a5fa"
                                            strokeWidth={2}
                                            dot={{ r: 3 }}
                                            activeDot={{ r: 5 }}
                                        />
                                    </LineChart>
                                </ResponsiveContainer>
                            </div>
                        )}
                    </section>

                    <section className="dashboard-panel monitor-config-panel">
                        <div className="panel-header">
                            <div>
                                <h3>Monitor configuration</h3>
                                <p>Current monitoring settings</p>
                            </div>
                        </div>

                        <div className="monitor-config-grid">
                            <div>
                                <span>HTTP method</span>
                                <strong>{monitor.method}</strong>
                            </div>

                            <div>
                                <span>Expected status code</span>
                                <strong>{monitor.expected_status_code}</strong>
                            </div>

                            <div>
                                <span>Check interval</span>
                                <strong>{monitor.interval_seconds}s</strong>
                            </div>

                            <div>
                                <span>Timeout</span>
                                <strong>{monitor.timeout_ms}ms</strong>
                            </div>

                            <div>
                                <span>Failure threshold</span>
                                <strong>{monitor.failure_threshold}</strong>
                            </div>

                            <div>
                                <span>Recovery threshold</span>
                                <strong>{monitor.recovery_threshold}</strong>
                            </div>

                            <div>
                                <span>Enabled</span>
                                <strong>{monitor.enabled ? "Yes" : "No"}</strong>
                            </div>

                            <div>
                                <span>Last checked</span>
                                <strong>{formatDate(monitor.last_checked_at)}</strong>
                            </div>
                        </div>
                    </section>

                    <section className="dashboard-panel monitor-history-panel">
                        <div className="panel-header">
                            <div>
                                <h3>Check history</h3>
                                <p>
                                    Individual health-check results
                                </p>
                            </div>

                            <span className="panel-count">
                                {total} total checks
                            </span>
                        </div>

                        {checks.length === 0 ? (
                            <div className="empty-state">
                                <Activity size={30} />
                                <h4>No check history</h4>
                                <p>
                                    Recorded health checks will appear here.
                                </p>
                            </div>
                        ) : (
                            <>
                                <div className="monitor-table-wrapper">
                                    <table className="monitor-table history-table">
                                        <thead>
                                            <tr>
                                                <th>Result</th>
                                                <th>Checked at</th>
                                                <th>HTTP status</th>
                                                <th>Response time</th>
                                                <th>Error</th>
                                            </tr>
                                        </thead>

                                        <tbody>
                                            {checks.map((check) => (
                                                <tr key={check.id}>
                                                    <td>
                                                        <span className={`check-result ${check.success ? "success" : "failure"}`}>
                                                            {check.success
                                                                ? <CheckCircle2 size={16} />
                                                                : <XCircle size={16} />}

                                                            {check.success
                                                                ? "Success"
                                                                : "Failed"}
                                                        </span>
                                                    </td>

                                                    <td>
                                                        {formatDate(check.checked_at)}
                                                    </td>

                                                    <td>
                                                        {check.status_code ?? "N/A"}
                                                    </td>

                                                    <td>
                                                        {formatDuration(check.response_time_ms)}
                                                    </td>

                                                    <td className="history-error-cell">
                                                        {check.error_message || check.error_type || "—"}
                                                    </td>
                                                </tr>
                                            ))}
                                        </tbody>
                                    </table>
                                </div>

                                <div className="monitor-pagination">
                                    <span>
                                        Showing {offset + 1}–{offset + checks.length} of {total}
                                    </span>

                                    <div>
                                        <button
                                            disabled={offset === 0}
                                            onClick={() =>
                                                setOffset(Math.max(0, offset - limit))
                                            }
                                        >
                                            Previous
                                        </button>

                                        <button
                                            disabled={!hasMore}
                                            onClick={() =>
                                                setOffset(offset + limit)
                                            }
                                        >
                                            Next
                                        </button>
                                    </div>
                                </div>
                            </>
                        )}
                    </section>
                </div>
            </main>
        </div>
    );
};

export default MonitorDetails;
