
import { useEffect, useState } from "react";
import { useParams, useNavigate } from "react-router-dom";

import {
    ArrowLeft,
    FolderKanban,
    Server,
    RefreshCw,
    Clock,
    Plus,
    X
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

    // Add service form state
    const [showServiceForm, setShowServiceForm] = useState(false);
    const [serviceName, setServiceName] = useState("");
    const [serviceDescription, setServiceDescription] = useState("");

    const [creatingService, setCreatingService] = useState(false);
    const [createError, setCreateError] = useState("");

    // Fetch project information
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

    // Fetch services belonging to the project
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

    // Create a new service
    const handleCreateService = async (e) => {
        e.preventDefault();

        setCreateError("");

        if (!serviceName.trim()) {
            setCreateError("Service name is required.");
            return;
        }

        try {
            setCreatingService(true);

            await api.post(
                `/projects/${projectId}/services`,
                {
                    name: serviceName.trim(),
                    description: serviceDescription.trim()
                }
            );

            // Reset form
            setServiceName("");
            setServiceDescription("");
            setShowServiceForm(false);

            // Fetch updated services
            await fetchServices();

        } catch (err) {
            console.error("Create service error:", err);

            setCreateError(
                err.response?.data?.message ||
                "Unable to create service. Please try again."
            );
        } finally {
            setCreatingService(false);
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

                        <div className="dashboard-error">
                            {error}
                        </div>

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
                                            onClick={() => {
                                                setCreateError("");
                                                setShowServiceForm(true);
                                            }}
                                        >
                                            <Plus size={17} />
                                            Add Service
                                        </button>

                                    </div>

                                </div>

                                {/* ADD SERVICE FORM */}

                                {showServiceForm && (

                                    <div className="service-form-overlay">

                                        <div className="service-form-card">

                                            <div className="service-form-header">

                                                <div>
                                                    <h3>Create Service</h3>
                                                    <p>
                                                        Add a service to this project.
                                                    </p>
                                                </div>

                                                <button
                                                    type="button"
                                                    className="service-close-button"
                                                    onClick={() => {
                                                        setShowServiceForm(false);
                                                        setCreateError("");
                                                    }}
                                                    disabled={creatingService}
                                                >
                                                    <X size={20} />
                                                </button>

                                            </div>

                                            <form onSubmit={handleCreateService}>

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
                                                        onClick={() => {
                                                            setShowServiceForm(false);
                                                            setCreateError("");
                                                        }}
                                                        disabled={creatingService}
                                                    >
                                                        Cancel
                                                    </button>

                                                    <button
                                                        type="submit"
                                                        className="add-service-button"
                                                        disabled={creatingService}
                                                    >
                                                        {creatingService ? (
                                                            <>
                                                                <RefreshCw
                                                                    size={16}
                                                                    className="spin"
                                                                />
                                                                Creating...
                                                            </>
                                                        ) : (
                                                            <>
                                                                <Plus size={16} />
                                                                Create Service
                                                            </>
                                                        )}
                                                    </button>

                                                </div>

                                            </form>

                                        </div>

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
