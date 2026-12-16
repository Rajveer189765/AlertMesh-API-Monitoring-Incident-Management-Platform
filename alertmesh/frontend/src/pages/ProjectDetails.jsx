
import { useEffect, useState } from "react";
import { useParams, useNavigate } from "react-router-dom";

import {
    ArrowLeft,
    FolderKanban,
    Server,
    RefreshCw,
    Clock,
    Plus,
    X,
    Pencil,
    Trash2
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

const ProjectDetails = () => {
    const { projectId } = useParams();
    const navigate = useNavigate();

    const [project, setProject] = useState(null);
    const [services, setServices] = useState([]);

    const [loading, setLoading] = useState(true);
    const [servicesLoading, setServicesLoading] = useState(true);

    const [error, setError] = useState("");
    const [servicesError, setServicesError] = useState("");

    // Create/edit form state
    const [showServiceForm, setShowServiceForm] = useState(false);
    const [editingService, setEditingService] = useState(null);

    const [serviceName, setServiceName] = useState("");
    const [serviceDescription, setServiceDescription] = useState("");

    const [savingService, setSavingService] = useState(false);
    const [createError, setCreateError] = useState("");

    // Delete state
    const [deletingServiceId, setDeletingServiceId] = useState(null);
    const [deleteError, setDeleteError] = useState("");

    const fetchProject = async () => {
        try {
            setLoading(true);
            setError("");

            const response = await api.get(`/projects/${projectId}`);
            setProject(response.data.project);
        } catch (err) {
            console.error("Project fetch error:", err);

            setError(
                err.response?.data?.message ||
                "Unable to load project details."
            );
        } finally {
            setLoading(false);
        }
    };

    const fetchServices = async () => {
        try {
            setServicesLoading(true);
            setServicesError("");

            const response = await api.get(
                `/projects/${projectId}/services`
            );

            setServices(response.data.services || []);
        } catch (err) {
            console.error("Services fetch error:", err);

            setServicesError(
                err.response?.data?.message ||
                "Unable to load services."
            );
        } finally {
            setServicesLoading(false);
        }
    };

    useEffect(() => {
        fetchProject();
        fetchServices();
    }, [projectId]);

    // Open form for creating a service
    const openCreateForm = () => {
        setEditingService(null);
        setServiceName("");
        setServiceDescription("");
        setCreateError("");
        setShowServiceForm(true);
    };

    // Open form with existing service information
    const openEditForm = (service) => {
        setEditingService(service);
        setServiceName(service.name);
        setServiceDescription(service.description || "");
        setCreateError("");
        setShowServiceForm(true);
    };

    const closeServiceForm = () => {
        if (savingService) return;

        setShowServiceForm(false);
        setEditingService(null);
        setServiceName("");
        setServiceDescription("");
        setCreateError("");
    };

    // Create or update a service
    const handleSaveService = async (e) => {
        e.preventDefault();
        setCreateError("");

        if (!serviceName.trim()) {
            setCreateError("Service name is required.");
            return;
        }

        const serviceData = {
            name: serviceName.trim(),
            description: serviceDescription.trim()
        };

        try {
            setSavingService(true);

            if (editingService) {
                await api.patch(
                    `/services/${editingService.id}`,
                    serviceData
                );
            } else {
                await api.post(
                    `/projects/${projectId}/services`,
                    serviceData
                );
            }

            setShowServiceForm(false);
            setEditingService(null);
            setServiceName("");
            setServiceDescription("");

            await fetchServices();
        } catch (err) {
            console.error("Save service error:", err);

            setCreateError(
                err.response?.data?.message ||
                "Unable to save service. Please try again."
            );
        } finally {
            setSavingService(false);
        }
    };

    // Delete a service
    const handleDeleteService = async (service) => {
        const confirmed = window.confirm(
            `Are you sure you want to delete "${service.name}"? This action cannot be undone.`
        );

        if (!confirmed) return;

        setDeletingServiceId(service.id);
        setDeleteError("");

        try {
            await api.delete(`/services/${service.id}`);
            await fetchServices();
        } catch (err) {
            console.error("Delete service error:", err);

            setDeleteError(
                err.response?.data?.message ||
                "Unable to delete service. Please try again."
            );
        } finally {
            setDeletingServiceId(null);
        }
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

                            {/* SERVICES SECTION */}

                            <section className="project-services-section">

                                <div className="project-services-header">

                                    <div>
                                        <span className="dashboard-eyebrow">
                                            PROJECT RESOURCES
                                        </span>

                                        <h2>Services</h2>

                                        <p>
                                            Services connected to this project.
                                        </p>
                                    </div>

                                    <div className="project-services-actions">

                                        <div className="services-count">
                                            {services.length} Services
                                        </div>

                                        <button
                                            className="add-service-button"
                                            onClick={openCreateForm}
                                        >
                                            <Plus size={17} />
                                            Add Service
                                        </button>

                                    </div>

                                </div>

                                {/* CREATE / EDIT SERVICE FORM */}

                                {showServiceForm && (

                                    <div className="service-form-overlay">

                                        <div className="service-form-card">

                                            <div className="service-form-header">

                                                <div>
                                                    <h3>
                                                        {editingService
                                                            ? "Edit Service"
                                                            : "Create Service"}
                                                    </h3>

                                                    <p>
                                                        {editingService
                                                            ? "Update your service information."
                                                            : "Add a service to this project."}
                                                    </p>
                                                </div>

                                                <button
                                                    type="button"
                                                    className="service-close-button"
                                                    onClick={closeServiceForm}
                                                    disabled={savingService}
                                                >
                                                    <X size={20} />
                                                </button>

                                            </div>

                                            <form onSubmit={handleSaveService}>

                                                <div className="service-form-group">

                                                    <label htmlFor="serviceName">
                                                        Service Name
                                                    </label>

                                                    <input
                                                        id="serviceName"
                                                        type="text"
                                                        placeholder="e.g. Authentication Service"
                                                        value={serviceName}
                                                        onChange={(e) =>
                                                            setServiceName(e.target.value)
                                                        }
                                                        maxLength={100}
                                                        required
                                                    />

                                                </div>

                                                <div className="service-form-group">

                                                    <label htmlFor="serviceDescription">
                                                        Description
                                                    </label>

                                                    <textarea
                                                        id="serviceDescription"
                                                        placeholder="What does this service do?"
                                                        value={serviceDescription}
                                                        onChange={(e) =>
                                                            setServiceDescription(e.target.value)
                                                        }
                                                        maxLength={1000}
                                                        rows={4}
                                                    />

                                                </div>

                                                {createError && (
                                                    <div className="service-form-error">
                                                        {createError}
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
                                                        {savingService ? (
                                                            <>
                                                                <RefreshCw
                                                                    size={16}
                                                                    className="spin"
                                                                />
                                                                Saving...
                                                            </>
                                                        ) : (
                                                            <>
                                                                {editingService
                                                                    ? "Save Changes"
                                                                    : "Create Service"}
                                                            </>
                                                        )}
                                                    </button>

                                                </div>

                                            </form>

                                        </div>

                                    </div>

                                )}

                                {/* DELETE ERROR */}

                                {deleteError && (
                                    <div className="service-form-error service-delete-error">
                                        {deleteError}
                                    </div>
                                )}

                                {/* SERVICES LIST */}

                                {servicesLoading ? (

                                    <div className="dashboard-loading">
                                        <RefreshCw
                                            size={24}
                                            className="spin"
                                        />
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

                                        <p>
                                            Create your first service to get started.
                                        </p>

                                    </div>

                                ) : (

                                    <div className="services-grid">

                                        {services.map((service) => (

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
                                                    Created:{" "}
                                                    {formatDate(service.created_at)}
                                                </div>

                                                <div className="service-card-actions">

                                                    <button
                                                        className="service-edit-button"
                                                        onClick={() =>
                                                            openEditForm(service)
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
                                                        {deletingServiceId === service.id ? (
                                                            <RefreshCw
                                                                size={14}
                                                                className="spin"
                                                            />
                                                        ) : (
                                                            <Trash2 size={14} />
                                                        )}
                                                        Delete
                                                    </button>

                                                </div>

                                            </article>

                                        ))}

                                    </div>

                                )}

                            </section>

                        </>

                    ) : null}

                </div>

            </main>

        </div>
    );
};

export default ProjectDetails;
