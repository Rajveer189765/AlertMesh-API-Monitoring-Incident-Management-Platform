
import { useCallback, useEffect, useState } from "react";
import { useParams, useNavigate } from "react-router-dom";
import {
    ArrowLeft, FolderKanban, Server, RefreshCw, Clock,
    Plus, X, Pencil, Trash2, Activity, Power
} from "lucide-react";

import api from "../services/api";
import Sidebar from "../components/layout/Sidebar";
import Navbar from "../components/layout/Navbar";

import "./Dashboard.css";
import "./ProjectDetails.css";

const formatDate = (date) => {
    if (!date) return "Not available";
    return new Date(date).toLocaleDateString();
};

const initialMonitorForm = {
    name: "",
    url: "",
    method: "GET",
    expectedStatusCode: 200,
    timeoutMs: 5000,
    intervalSeconds: 60,
    failureThreshold: 3,
    recoveryThreshold: 2
};

const ProjectDetails = () => {
    const { projectId } = useParams();
    const navigate = useNavigate();

    const [project, setProject] = useState(null);
    const [services, setServices] = useState([]);
    const [monitors, setMonitors] = useState([]);

    const [loading, setLoading] = useState(true);
    const [servicesLoading, setServicesLoading] = useState(true);
    const [monitorsLoading, setMonitorsLoading] = useState(true);

    const [error, setError] = useState("");
    const [servicesError, setServicesError] = useState("");
    const [monitorsError, setMonitorsError] = useState("");

    // Service form state
    const [showServiceForm, setShowServiceForm] = useState(false);
    const [editingService, setEditingService] = useState(null);
    const [serviceName, setServiceName] = useState("");
    const [serviceDescription, setServiceDescription] = useState("");
    const [savingService, setSavingService] = useState(false);
    const [serviceFormError, setServiceFormError] = useState("");
    const [deletingServiceId, setDeletingServiceId] = useState(null);

    // Monitor form state
    const [showMonitorForm, setShowMonitorForm] = useState(false);
    const [selectedService, setSelectedService] = useState(null);
    const [editingMonitor, setEditingMonitor] = useState(null);
    const [monitorForm, setMonitorForm] = useState(initialMonitorForm);
    const [savingMonitor, setSavingMonitor] = useState(false);
    const [monitorFormError, setMonitorFormError] = useState("");

    // Monitor action state
    const [deletingMonitorId, setDeletingMonitorId] = useState(null);
    const [togglingMonitorId, setTogglingMonitorId] = useState(null);

    const fetchProject = useCallback(async () => {
        try {
            setLoading(true);
            setError("");

            const response = await api.get(`/projects/${projectId}`);
            setProject(response.data.project);
        } catch (err) {
            setError(
                err.response?.data?.message ||
                "Unable to load project details."
            );
        } finally {
            setLoading(false);
        }
    }, [projectId]);

    const fetchServices = useCallback(async () => {
        try {
            setServicesLoading(true);
            setServicesError("");

            const response = await api.get(
                `/projects/${projectId}/services`
            );

            setServices(response.data.services || []);
        } catch (err) {
            setServicesError(
                err.response?.data?.message ||
                "Unable to load services."
            );
        } finally {
            setServicesLoading(false);
        }
    }, [projectId]);

    const fetchMonitors = useCallback(async () => {
        try {
            setMonitorsLoading(true);
            setMonitorsError("");

            const response = await api.get("/monitors");
            setMonitors(response.data.monitors || []);
        } catch (err) {
            setMonitorsError(
                err.response?.data?.message ||
                "Unable to load monitors."
            );
        } finally {
            setMonitorsLoading(false);
        }
    }, []);

    useEffect(() => {
        fetchProject();
        fetchServices();
        fetchMonitors();
    }, [fetchProject, fetchServices, fetchMonitors]);

    // SERVICE MANAGEMENT

    const openCreateService = () => {
        setEditingService(null);
        setServiceName("");
        setServiceDescription("");
        setServiceFormError("");
        setShowServiceForm(true);
    };

    const openEditService = (service) => {
        setEditingService(service);
        setServiceName(service.name);
        setServiceDescription(service.description || "");
        setServiceFormError("");
        setShowServiceForm(true);
    };

    const closeServiceForm = () => {
        if (savingService) return;
        setShowServiceForm(false);
        setEditingService(null);
        setServiceFormError("");
    };

    const handleSaveService = async (e) => {
        e.preventDefault();
        setServiceFormError("");

        if (!serviceName.trim()) {
            setServiceFormError("Service name is required.");
            return;
        }

        const data = {
            name: serviceName.trim(),
            description: serviceDescription.trim()
        };

        try {
            setSavingService(true);

            if (editingService) {
                await api.patch(
                    `/services/${editingService.id}`,
                    data
                );
            } else {
                await api.post(`/projects/${projectId}/services`, data);
            }

            setShowServiceForm(false);
            setEditingService(null);
            await fetchServices();
        } catch (err) {
            setServiceFormError(
                err.response?.data?.message ||
                "Unable to save service."
            );
        } finally {
            setSavingService(false);
        }
    };

    const handleDeleteService = async (service) => {
        const confirmed = window.confirm(
            `Delete "${service.name}"? Its monitors and related records may also be deleted.`
        );

        if (!confirmed) return;

        try {
            setDeletingServiceId(service.id);
            await api.delete(`/services/${service.id}`);

            await Promise.all([
                fetchServices(),
                fetchMonitors()
            ]);
        } catch (err) {
            window.alert(
                err.response?.data?.message ||
                "Unable to delete service."
            );
        } finally {
            setDeletingServiceId(null);
        }
    };

    // MONITOR FORM MANAGEMENT

    const openCreateMonitor = (service) => {
        setSelectedService(service);
        setEditingMonitor(null);
        setMonitorForm({ ...initialMonitorForm });
        setMonitorFormError("");
        setShowMonitorForm(true);
    };

    const openEditMonitor = (monitor) => {
        const service = services.find(
            (item) => item.id === monitor.service_id
        );

        setSelectedService(service || null);
        setEditingMonitor(monitor);

        setMonitorForm({
            name: monitor.name || "",
            url: monitor.url || "",
            method: monitor.method || "GET",
            expectedStatusCode: monitor.expected_status_code ?? 200,
            timeoutMs: monitor.timeout_ms ?? 5000,
            intervalSeconds: monitor.interval_seconds ?? 60,
            failureThreshold: monitor.failure_threshold ?? 3,
            recoveryThreshold: monitor.recovery_threshold ?? 2
        });

        setMonitorFormError("");
        setShowMonitorForm(true);
    };

    const closeMonitorForm = () => {
        if (savingMonitor) return;

        setShowMonitorForm(false);
        setSelectedService(null);
        setEditingMonitor(null);
        setMonitorFormError("");
    };

    const updateMonitorField = (field, value) => {
        setMonitorForm((previous) => ({
            ...previous,
            [field]: value
        }));
    };

    const handleSaveMonitor = async (e) => {
        e.preventDefault();
        setMonitorFormError("");

        if (!monitorForm.name.trim() || !monitorForm.url.trim()) {
            setMonitorFormError("Monitor name and URL are required.");
            return;
        }

        const monitorData = {
            name: monitorForm.name.trim(),
            url: monitorForm.url.trim(),
            method: monitorForm.method,
            expectedStatusCode: Number(monitorForm.expectedStatusCode),
            timeoutMs: Number(monitorForm.timeoutMs),
            intervalSeconds: Number(monitorForm.intervalSeconds),
            failureThreshold: Number(monitorForm.failureThreshold),
            recoveryThreshold: Number(monitorForm.recoveryThreshold)
        };

        try {
            setSavingMonitor(true);

            if (editingMonitor) {
                await api.patch(
                    `/monitors/${editingMonitor.id}`,
                    monitorData
                );
            } else {
                await api.post("/monitors", {
                    ...monitorData,
                    serviceId: selectedService.id
                });
            }

            setShowMonitorForm(false);
            setSelectedService(null);
            setEditingMonitor(null);

            await fetchMonitors();
        } catch (err) {
            console.error("Save monitor error:", err);

            const validationErrors = err.response?.data?.errors;
            const firstValidationError = validationErrors?.[0]?.message;

            setMonitorFormError(
                firstValidationError ||
                err.response?.data?.message ||
                "Unable to save monitor."
            );
        } finally {
            setSavingMonitor(false);
        }
    };

    // ENABLE / DISABLE MONITOR

    const handleToggleMonitor = async (monitor) => {
        const currentlyEnabled = monitor.enabled;

        try {
            setTogglingMonitorId(monitor.id);

            await api.patch(`/monitors/${monitor.id}`, {
                enabled: !currentlyEnabled
            });

            await fetchMonitors();
        } catch (err) {
            window.alert(
                err.response?.data?.message ||
                "Unable to update monitor status."
            );
        } finally {
            setTogglingMonitorId(null);
        }
    };

    // DELETE MONITOR

    const handleDeleteMonitor = async (monitor) => {
        const confirmed = window.confirm(
            `Delete monitor "${monitor.name}"? Its associated check history and incident records may also be deleted.`
        );

        if (!confirmed) return;

        try {
            setDeletingMonitorId(monitor.id);

            await api.delete(`/monitors/${monitor.id}`);

            await fetchMonitors();
        } catch (err) {
            window.alert(
                err.response?.data?.message ||
                "Unable to delete monitor."
            );
        } finally {
            setDeletingMonitorId(null);
        }
    };

    // HELPERS

    // Members can only view, and create monitors. The API enforces this too.
    const canManage = ["OWNER", "ADMIN"].includes(project?.user_role);

    const getServiceMonitors = (serviceId) => {
        return monitors.filter(
            (monitor) => monitor.service_id === serviceId
        );
    };

    const getStatusClass = (status) => {
        const normalized = (status || "PENDING").toUpperCase();

        if (normalized === "HEALTHY") return "monitor-status-healthy";
        if (normalized === "DOWN") return "monitor-status-down";
        if (normalized === "DEGRADED") return "monitor-status-degraded";

        return "monitor-status-pending";
    };

    return (
        <div className="dashboard-layout">
            <Sidebar />

            <main className="dashboard-main">
                <Navbar />

                <div className="dashboard-content">
                    <button
                        className="project-back-button"
                        onClick={() => navigate("/projects")}
                    >
                        <ArrowLeft size={17} />
                        Back to Projects
                    </button>

                    {loading ? (
                        <div className="dashboard-loading">
                            <RefreshCw size={25} className="spin" />
                            <p>Loading project...</p>
                        </div>
                    ) : error ? (
                        <div className="dashboard-error">{error}</div>
                    ) : project ? (
                        <>
                            {/* PROJECT INFORMATION */}

                            <section className="project-details-card">
                                <div className="project-details-icon">
                                    <FolderKanban size={26} />
                                </div>

                                <div className="project-details-info">
                                    <span className="dashboard-eyebrow">
                                        PROJECT DETAILS
                                    </span>

                                    <h1>{project.name}</h1>

                                    <p>
                                        {project.description ||
                                            "No description provided."}
                                    </p>
                                </div>

                                <div className="project-metadata">
                                    <div className="project-metadata-item">
                                        <Clock size={17} />
                                        <div>
                                            <span>Created</span>
                                            <strong>
                                                {formatDate(project.created_at)}
                                            </strong>
                                        </div>
                                    </div>

                                    <div className="project-metadata-item">
                                        <FolderKanban size={17} />
                                        <div>
                                            <span>Timezone</span>
                                            <strong>
                                                {project.timezone || "Not set"}
                                            </strong>
                                        </div>
                                    </div>
                                </div>
                            </section>

                            {/* SERVICES */}

                            <section className="project-services-section">
                                <div className="project-services-header">
                                    <div>
                                        <span className="dashboard-eyebrow">
                                            PROJECT RESOURCES
                                        </span>
                                        <h2>Services</h2>
                                        <p>
                                            Services and their monitored endpoints.
                                        </p>
                                    </div>

                                    <div className="project-services-actions">
                                        <div className="services-count">
                                            {services.length} Services
                                        </div>

                                        {canManage && (
                                            <button
                                                className="add-service-button"
                                                onClick={openCreateService}
                                            >
                                                <Plus size={17} />
                                                Add Service
                                            </button>
                                        )}
                                    </div>
                                </div>

                                {servicesLoading ? (
                                    <div className="dashboard-loading">
                                        <RefreshCw size={24} className="spin" />
                                        <p>Loading services...</p>
                                    </div>
                                ) : servicesError ? (
                                    <div className="dashboard-error">
                                        {servicesError}
                                    </div>
                                ) : services.length === 0 ? (
                                    <div className="services-empty-state">
                                        <Server size={38} />
                                        <h3>No services yet</h3>
                                        {canManage && (
                                            <p>Create your first service to get started.</p>
                                        )}
                                    </div>
                                ) : (
                                    <div className="services-grid">
                                        {services.map((service) => {
                                            const serviceMonitors =
                                                getServiceMonitors(service.id);

                                            return (
                                                <article
                                                    className="service-card"
                                                    key={service.id}
                                                >
                                                    <div className="service-card-icon">
                                                        <Server size={21} />
                                                    </div>

                                                    <h3>{service.name}</h3>

                                                    <p>
                                                        {service.description ||
                                                            "No description provided."}
                                                    </p>

                                                    <div className="service-card-footer">
                                                        Created: {formatDate(service.created_at)}
                                                    </div>

                                                    {canManage && (
                                                        <div className="service-card-actions">
                                                            <button
                                                                className="service-edit-button"
                                                                onClick={() =>
                                                                    openEditService(service)
                                                                }
                                                            >
                                                                <Pencil size={14} />
                                                                Edit
                                                            </button>

                                                            <button
                                                                className="service-delete-button"
                                                                onClick={() =>
                                                                    handleDeleteService(service)
                                                                }
                                                                disabled={
                                                                    deletingServiceId === service.id
                                                                }
                                                            >
                                                                {deletingServiceId === service.id
                                                                    ? <RefreshCw size={14} className="spin" />
                                                                    : <Trash2 size={14} />}
                                                                Delete
                                                            </button>
                                                        </div>
                                                    )}

                                                    {/* MONITORS */}

                                                    <div className="service-monitors-section">
                                                        <div className="service-monitors-header">
                                                            <div>
                                                                <Activity size={16} />
                                                                <strong>Monitors</strong>
                                                                <span>
                                                                    {serviceMonitors.length}
                                                                </span>
                                                            </div>

                                                            <button
                                                                className="add-monitor-button"
                                                                onClick={() =>
                                                                    openCreateMonitor(service)
                                                                }
                                                            >
                                                                <Plus size={14} />
                                                                Add
                                                            </button>
                                                        </div>

                                                        {monitorsLoading ? (
                                                            <p className="monitor-muted">
                                                                Loading monitors...
                                                            </p>
                                                        ) : monitorsError ? (
                                                            <p className="monitor-error">
                                                                {monitorsError}
                                                            </p>
                                                        ) : serviceMonitors.length === 0 ? (
                                                            <p className="monitor-muted">
                                                                No monitors configured.
                                                            </p>
                                                        ) : (
                                                            <div className="service-monitor-list">
                                                                {serviceMonitors.map((monitor) => (
                                                                    <div
                                                                        className="service-monitor-item"
                                                                        key={monitor.id}
                                                                    >
                                                                        <div className="service-monitor-info">
                                                                            <strong>
                                                                                {monitor.name}
                                                                            </strong>
                                                                            <span title={monitor.url}>
                                                                                {monitor.method} · {monitor.url}
                                                                            </span>

                                                                            <span className={
                                                                                monitor.enabled
                                                                                    ? "monitor-enabled-label"
                                                                                    : "monitor-disabled-label"
                                                                            }>
                                                                                {monitor.enabled
                                                                                    ? "Enabled"
                                                                                    : "Disabled"}
                                                                            </span>
                                                                        </div>

                                                                        <div className="monitor-actions">
                                                                            <span
                                                                                className={`monitor-status ${getStatusClass(
                                                                                    monitor.current_status
                                                                                )}`}
                                                                            >
                                                                                {monitor.current_status || "PENDING"}
                                                                            </span>

                                                                            {canManage && (
                                                                                <>
                                                                                    <button
                                                                                        className="monitor-action-button"
                                                                                        title="Edit monitor"
                                                                                        onClick={() =>
                                                                                            openEditMonitor(monitor)
                                                                                        }
                                                                                    >
                                                                                        <Pencil size={14} />
                                                                                    </button>

                                                                                    <button
                                                                                        className="monitor-action-button"
                                                                                        title={
                                                                                            monitor.enabled
                                                                                                ? "Disable monitor"
                                                                                                : "Enable monitor"
                                                                                        }
                                                                                        onClick={() =>
                                                                                            handleToggleMonitor(monitor)
                                                                                        }
                                                                                        disabled={
                                                                                            togglingMonitorId === monitor.id
                                                                                        }
                                                                                    >
                                                                                        {togglingMonitorId === monitor.id ? (
                                                                                            <RefreshCw size={14} className="spin" />
                                                                                        ) : (
                                                                                            <Power size={14} />
                                                                                        )}
                                                                                    </button>

                                                                                    <button
                                                                                        className="monitor-action-button monitor-delete-action"
                                                                                        title="Delete monitor"
                                                                                        onClick={() =>
                                                                                            handleDeleteMonitor(monitor)
                                                                                        }
                                                                                        disabled={
                                                                                            deletingMonitorId === monitor.id
                                                                                        }
                                                                                    >
                                                                                        {deletingMonitorId === monitor.id ? (
                                                                                            <RefreshCw size={14} className="spin" />
                                                                                        ) : (
                                                                                            <Trash2 size={14} />
                                                                                        )}
                                                                                    </button>
                                                                                </>
                                                                            )}
                                                                        </div>
                                                                    </div>
                                                                ))}
                                                            </div>
                                                        )}
                                                    </div>
                                                </article>
                                            );
                                        })}
                                    </div>
                                )}
                            </section>
                        </>
                    ) : null}
                </div>
            </main>

            {/* CREATE / EDIT SERVICE MODAL */}

            {showServiceForm && (
                <div className="service-form-overlay">
                    <div className="service-form-card">
                        <div className="service-form-header">
                            <div>
                                <h3>
                                    {editingService ? "Edit Service" : "Create Service"}
                                </h3>
                                <p>Manage your project service.</p>
                            </div>

                            <button
                                className="service-close-button"
                                onClick={closeServiceForm}
                                disabled={savingService}
                            >
                                <X size={20} />
                            </button>
                        </div>

                        <form onSubmit={handleSaveService}>
                            <div className="service-form-group">
                                <label htmlFor="serviceName">Service Name</label>
                                <input
                                    id="serviceName"
                                    value={serviceName}
                                    onChange={(e) => setServiceName(e.target.value)}
                                    maxLength={100}
                                    required
                                />
                            </div>

                            <div className="service-form-group">
                                <label htmlFor="serviceDescription">Description</label>
                                <textarea
                                    id="serviceDescription"
                                    value={serviceDescription}
                                    onChange={(e) =>
                                        setServiceDescription(e.target.value)
                                    }
                                    maxLength={1000}
                                    rows={4}
                                />
                            </div>

                            {serviceFormError && (
                                <div className="service-form-error">
                                    {serviceFormError}
                                </div>
                            )}

                            <div className="service-form-actions">
                                <button
                                    type="button"
                                    className="service-cancel-button"
                                    onClick={closeServiceForm}
                                    disabled={savingService}
                                >
                                    Cancel
                                </button>

                                <button
                                    type="submit"
                                    className="add-service-button"
                                    disabled={savingService}
                                >
                                    {savingService ? "Saving..." : "Save Service"}
                                </button>
                            </div>
                        </form>
                    </div>
                </div>
            )}

            {/* CREATE / EDIT MONITOR MODAL */}

            {showMonitorForm && (
                <div className="service-form-overlay">
                    <div className="service-form-card monitor-form-card">
                        <div className="service-form-header">
                            <div>
                                <h3>
                                    {editingMonitor ? "Edit Monitor" : "Create Monitor"}
                                </h3>
                                <p>
                                    {editingMonitor
                                        ? "Update your monitor configuration."
                                        : `Add an HTTP health check to ${selectedService?.name}.`}
                                </p>
                            </div>

                            <button
                                className="service-close-button"
                                onClick={closeMonitorForm}
                                disabled={savingMonitor}
                            >
                                <X size={20} />
                            </button>
                        </div>

                        <form onSubmit={handleSaveMonitor}>
                            <div className="service-form-group">
                                <label htmlFor="monitorName">Monitor Name</label>
                                <input
                                    id="monitorName"
                                    placeholder="e.g. Login API"
                                    value={monitorForm.name}
                                    onChange={(e) =>
                                        updateMonitorField("name", e.target.value)
                                    }
                                    maxLength={100}
                                    required
                                />
                            </div>

                            <div className="service-form-group">
                                <label htmlFor="monitorUrl">Endpoint URL</label>
                                <input
                                    id="monitorUrl"
                                    type="url"
                                    placeholder="https://api.example.com/health"
                                    value={monitorForm.url}
                                    onChange={(e) =>
                                        updateMonitorField("url", e.target.value)
                                    }
                                    required
                                />
                            </div>

                            <div className="monitor-form-grid">
                                <div className="service-form-group">
                                    <label htmlFor="monitorMethod">HTTP Method</label>
                                    <select
                                        id="monitorMethod"
                                        value={monitorForm.method}
                                        onChange={(e) =>
                                            updateMonitorField("method", e.target.value)
                                        }
                                    >
                                        {["GET", "POST", "PUT", "PATCH", "DELETE"].map(
                                            (method) => (
                                                <option key={method} value={method}>
                                                    {method}
                                                </option>
                                            )
                                        )}
                                    </select>
                                </div>

                                <div className="service-form-group">
                                    <label htmlFor="expectedStatusCode">
                                        Expected Status
                                    </label>
                                    <input
                                        id="expectedStatusCode"
                                        type="number"
                                        min="100"
                                        max="599"
                                        value={monitorForm.expectedStatusCode}
                                        onChange={(e) =>
                                            updateMonitorField(
                                                "expectedStatusCode",
                                                e.target.value
                                            )
                                        }
                                        required
                                    />
                                </div>

                                <div className="service-form-group">
                                    <label htmlFor="timeoutMs">Timeout (ms)</label>
                                    <input
                                        id="timeoutMs"
                                        type="number"
                                        min="1"
                                        max="60000"
                                        value={monitorForm.timeoutMs}
                                        onChange={(e) =>
                                            updateMonitorField("timeoutMs", e.target.value)
                                        }
                                        required
                                    />
                                </div>

                                <div className="service-form-group">
                                    <label htmlFor="intervalSeconds">
                                        Interval (seconds)
                                    </label>
                                    <input
                                        id="intervalSeconds"
                                        type="number"
                                        min="10"
                                        max="86400"
                                        value={monitorForm.intervalSeconds}
                                        onChange={(e) =>
                                            updateMonitorField(
                                                "intervalSeconds",
                                                e.target.value
                                            )
                                        }
                                        required
                                    />
                                </div>

                                <div className="service-form-group">
                                    <label htmlFor="failureThreshold">
                                        Failure Threshold
                                    </label>
                                    <input
                                        id="failureThreshold"
                                        type="number"
                                        min="1"
                                        max="20"
                                        value={monitorForm.failureThreshold}
                                        onChange={(e) =>
                                            updateMonitorField(
                                                "failureThreshold",
                                                e.target.value
                                            )
                                        }
                                        required
                                    />
                                </div>

                                <div className="service-form-group">
                                    <label htmlFor="recoveryThreshold">
                                        Recovery Threshold
                                    </label>
                                    <input
                                        id="recoveryThreshold"
                                        type="number"
                                        min="1"
                                        max="20"
                                        value={monitorForm.recoveryThreshold}
                                        onChange={(e) =>
                                            updateMonitorField(
                                                "recoveryThreshold",
                                                e.target.value
                                            )
                                        }
                                        required
                                    />
                                </div>
                            </div>

                            {monitorFormError && (
                                <div className="service-form-error">
                                    {monitorFormError}
                                </div>
                            )}

                            <div className="service-form-actions">
                                <button
                                    type="button"
                                    className="service-cancel-button"
                                    onClick={closeMonitorForm}
                                    disabled={savingMonitor}
                                >
                                    Cancel
                                </button>

                                <button
                                    type="submit"
                                    className="add-service-button"
                                    disabled={savingMonitor}
                                >
                                    {savingMonitor ? (
                                        <>
                                            <RefreshCw size={15} className="spin" />
                                            Saving...
                                        </>
                                    ) : (
                                        <>
                                            {editingMonitor
                                                ? <Pencil size={15} />
                                                : <Plus size={15} />}
                                            {editingMonitor
                                                ? "Save Changes"
                                                : "Create Monitor"}
                                        </>
                                    )}
                                </button>
                            </div>
                        </form>
                    </div>
                </div>
            )}
        </div>
    );
};

export default ProjectDetails;
