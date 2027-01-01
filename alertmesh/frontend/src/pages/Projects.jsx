
import {
    useCallback,
    useEffect,
    useState
} from "react";

import { useNavigate } from "react-router-dom";
import {
    FolderKanban,
    Plus,
    RefreshCw,
    Pencil,
    Trash2,
    X
} from "lucide-react";

import api from "../services/api";
import Sidebar from "../components/layout/Sidebar";
import Navbar from "../components/layout/Navbar";

import "./Dashboard.css";
import "./Projects.css";

const Projects = () => {
    const navigate = useNavigate();
    const [projects, setProjects] = useState([]);
    const [loading, setLoading] = useState(true);
    const [submitting, setSubmitting] = useState(false);
    const [error, setError] = useState("");

    const [showForm, setShowForm] = useState(false);
    const [editingProject, setEditingProject] = useState(null);

    const [formData, setFormData] = useState({
        name: "",
        description: "",
        timezone: "Asia/Kolkata"
    });

    const fetchProjects = useCallback(async () => {
        try {
            setLoading(true);
            setError("");

            const response = await api.get("/projects");
            setProjects(response.data.projects || []);
        } catch (err) {
            setError(
                err.response?.data?.message ||
                "Unable to load projects."
            );
        } finally {
            setLoading(false);
        }
    }, []);

    useEffect(() => {
        fetchProjects();
    }, [fetchProjects]);

    const openCreateForm = () => {
        setEditingProject(null);

        setFormData({
            name: "",
            description: "",
            timezone: "Asia/Kolkata"
        });

        setError("");
        setShowForm(true);
    };

    const openEditForm = (project) => {
        setEditingProject(project);

        setFormData({
            name: project.name || "",
            description: project.description || "",
            timezone: project.timezone || "Asia/Kolkata"
        });

        setError("");
        setShowForm(true);
    };

    const handleChange = (event) => {
        const { name, value } = event.target;

        setFormData((previous) => ({
            ...previous,
            [name]: value
        }));
    };

    const handleSubmit = async (event) => {
        event.preventDefault();

        try {
            setSubmitting(true);
            setError("");

            if (editingProject) {
                await api.patch(
                    `/projects/${editingProject.id}`,
                    formData
                );
            } else {
                await api.post("/projects", formData);
            }

            setShowForm(false);
            setEditingProject(null);

            await fetchProjects();
        } catch (err) {
            setError(
                err.response?.data?.message ||
                "Unable to save project."
            );
        } finally {
            setSubmitting(false);
        }
    };

    const handleDelete = async (project) => {
        const confirmed = window.confirm(
            `Are you sure you want to delete "${project.name}"?`
        );

        if (!confirmed) return;

        try {
            setError("");

            await api.delete(`/projects/${project.id}`);

            await fetchProjects();
        } catch (err) {
            setError(
                err.response?.data?.message ||
                "Unable to delete project."
            );
        }
    };

    return (
        <div className="dashboard-layout">
            <Sidebar />

            <main className="dashboard-main">
                <Navbar />

                <div className="dashboard-content">
                    <section className="projects-heading">
                        <div>
                            <span className="dashboard-eyebrow">
                                WORKSPACE MANAGEMENT
                            </span>

                            <h1>Your Projects</h1>

                            <p>
                                Organize your services and monitors
                                into separate projects.
                            </p>
                        </div>

                        <button
                            className="project-create-button"
                            onClick={openCreateForm}
                        >
                            <Plus size={17} />
                            Create Project
                        </button>
                    </section>

                    {error && (
                        <div className="dashboard-error">
                            <span>{error}</span>
                        </div>
                    )}

                    {loading ? (
                        <div className="dashboard-loading">
                            <RefreshCw size={25} className="spin" />
                            <p>Loading projects...</p>
                        </div>
                    ) : projects.length === 0 ? (
                        <div className="projects-empty dashboard-panel">
                            <FolderKanban size={38} />

                            <h3>No projects yet</h3>

                            <p>
                                Create your first project to start
                                organizing your monitored services.
                            </p>

                            <button
                                className="project-create-button"
                                onClick={openCreateForm}
                            >
                                <Plus size={17} />
                                Create your first project
                            </button>
                        </div>
                    ) : (
                        <section className="projects-grid">
                            {projects.map((project) => (
                                <article
                                    className="project-card"
                                    key={project.id}
                                >
                                    <div className="project-card-top">
                                        <div className="project-icon">
                                            <FolderKanban size={22} />
                                        </div>

                                        {project.user_role === "OWNER" && (
                                            <div className="project-actions">
                                                <button
                                                    title="Edit project"
                                                    onClick={() =>
                                                        openEditForm(project)
                                                    }
                                                >
                                                    <Pencil size={16} />
                                                </button>

                                                <button
                                                    title="Delete project"
                                                    className="delete-action"
                                                    onClick={() =>
                                                        handleDelete(project)
                                                    }
                                                >
                                                    <Trash2 size={16} />
                                                </button>
                                            </div>
                                        )}
                                    </div>

                                    <h3>{project.name}</h3>

                                    <p>
                                        {project.description ||
                                            "No description provided."}
                                    </p>

                                    <button
                                        className="project-create-button"
                                        onClick={() => navigate(`/projects/${project.id}`)}
                                    >
                                        View Project
                                    </button>

                                    <div className="project-card-footer">
                                        <span>
                                            {project.user_role}
                                        </span>

                                        <span>
                                            {new Date(
                                                project.created_at
                                            ).toLocaleDateString()}
                                        </span>
                                    </div>
                                </article>
                            ))}
                        </section>
                    )}
                </div>
            </main>

            {showForm && (
                <div className="project-modal-overlay">
                    <div className="project-modal">
                        <div className="project-modal-header">
                            <div>
                                <h2>
                                    {editingProject
                                        ? "Edit Project"
                                        : "Create Project"}
                                </h2>

                                <p>
                                    Enter your project's details below.
                                </p>
                            </div>

                            <button
                                onClick={() => setShowForm(false)}
                                className="modal-close-button"
                                aria-label="Close form"
                            >
                                <X size={20} />
                            </button>
                        </div>

                        <form onSubmit={handleSubmit}>
                            <div className="form-group">
                                <label htmlFor="project-name">
                                    Project name
                                </label>

                                <input
                                    id="project-name"
                                    name="name"
                                    value={formData.name}
                                    onChange={handleChange}
                                    placeholder="e.g. Production API"
                                    maxLength={100}
                                    required
                                />
                            </div>

                            <div className="form-group">
                                <label htmlFor="project-description">
                                    Description
                                </label>

                                <textarea
                                    id="project-description"
                                    name="description"
                                    value={formData.description}
                                    onChange={handleChange}
                                    placeholder="Describe your project..."
                                    maxLength={1000}
                                    rows={4}
                                />
                            </div>

                            <div className="form-group">
                                <label htmlFor="project-timezone">
                                    Timezone
                                </label>

                                <input
                                    id="project-timezone"
                                    name="timezone"
                                    value={formData.timezone}
                                    onChange={handleChange}
                                    required
                                />
                            </div>

                            <div className="project-form-actions">
                                <button
                                    type="button"
                                    className="project-cancel-button"
                                    onClick={() => setShowForm(false)}
                                >
                                    Cancel
                                </button>

                                <button
                                    type="submit"
                                    className="project-create-button"
                                    disabled={submitting}
                                >
                                    {submitting
                                        ? "Saving..."
                                        : editingProject
                                            ? "Save Changes"
                                            : "Create Project"}
                                </button>
                            </div>
                        </form>
                    </div>
                </div>
            )}
        </div>
    );
};

export default Projects;
